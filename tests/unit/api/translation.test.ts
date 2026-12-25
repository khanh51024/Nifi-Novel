import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/chapters/[id]/translations/route";
import { DELETE as deletePrivate, GET as getPrivate, POST as postPrivate } from "@/app/api/v1/me/private-translations/[chapterId]/route";
import { GET } from "@/app/api/v1/translations/[id]/route";
import { translationEventSchema } from "@/lib/contracts/translation";
import { parseNdjsonStream } from "@/lib/utils/ndjson";
import { ApiProblem } from "@/server/http/errors";

const { rpc, requireActor, getActor, revalidateTag } = vi.hoisted(() => ({
  rpc: vi.fn(), requireActor: vi.fn(), getActor: vi.fn(), revalidateTag: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {}, after: vi.fn(),
}));
vi.mock("next/cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/cache")>(), revalidateTag,
}));
vi.mock("@/server/auth/get-actor", () => ({ requireActor, getActor }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const origin = "http://localhost:3000";
const chapterId = "9e2e2d8e-3b40-4bb4-936f-2a3d0b920a81";
const novelId = "ecabc1a3-c63d-4489-a8c7-afc9cd0a12c4";
const id = "972a67e0-0f88-4cb2-9716-5b637f0fdaa0";
const lease = "badea08f-1de1-48b6-a013-ecf3b6501977";
const actor = { userId: "67e64e43-5169-4794-814c-3b65bbbe6f95", roles: ["reader"], aal: "aal1", bannedUntil: null };
const state = { id, status: "processing", isSourceOutdated: false, isStale: false, paragraphs: {}, totalParagraphs: 2,
  title: null, leaseActive: true, retryAfter: 4 };

function post(body: unknown = { translationId: null, force: false }, requestOrigin = origin) {
  return POST(new NextRequest(`${origin}/api/v1/chapters/${chapterId}/translations`, {
    method: "POST", body: JSON.stringify(body), headers: { Origin: requestOrigin },
  }), { params: Promise.resolve({ id: chapterId }) });
}

function get() {
  return GET(new NextRequest(`${origin}/api/v1/translations/${id}`, { headers: { "x-forwarded-for": "192.0.2.12" } }),
    { params: Promise.resolve({ id }) });
}

async function events(response: Response) {
  expect(response.headers.get("Content-Type")).toContain("application/x-ndjson");
  return Array.fromAsync(parseNdjsonStream(response.body!, translationEventSchema));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("AI_MOCK", "1");
  requireActor.mockResolvedValue(actor);
  getActor.mockResolvedValue(null);
  rpc.mockImplementation(async (name) => ({ data: {
    translation_source: { novelId, language: "en", sourceHash: "\\x0012", title: "The Dawn",
      content: "She walked through the door and listened.\n\n***" },
    start_translation: { status: "started", state, leaseToken: lease, nextIndex: 0 },
    translation_glossary: { fingerprint: "", terms: [] },
    save_translation_chunk: { status: "done" },
    check_public_rate_limit: true,
    translation_state: state,
  }[name as string], error: null }));
});

afterEach(() => vi.unstubAllEnvs());

describe("POST chapter translations", () => {
  it.each(["1", "fail-first"])("streams durable NDJSON and expires chapter and novel tags in mock mode %s", async (mode) => {
    vi.stubEnv("AI_MOCK", mode);
    const response = await post();
    expect(response.status).toBe(200);
    expect((await events(response)).map(({ type }) => type)).toEqual(["meta", "title", "paragraph", "paragraph", "done"]);
    expect(rpc).toHaveBeenCalledWith("save_translation_chunk", expect.objectContaining({
      p_lease_token: lease, p_provider: "mock", p_paragraphs: { 0: expect.any(String), 1: "***" },
    }));
    expect(revalidateTag).toHaveBeenCalledWith(`chapter:${chapterId}`, { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith(`novel:${novelId}`, { expire: 0 });
  });

  it.each(["cached", "busy"] as const)("returns %s metadata with stored paragraphs and no provider call", async (status) => {
    rpc.mockResolvedValueOnce({ data: { novelId, language: "en", sourceHash: "hash", title: "Dawn", content: "One\n\nTwo" } });
    rpc.mockResolvedValueOnce({ data: { status, state: {
      ...state, status: status === "cached" ? "done" : "processing", paragraphs: { 0: "Một", 1: "Hai" },
    }, nextIndex: 2 } });
    const response = await post();
    expect(response.status).toBe(status === "busy" ? 202 : 200);
    if (status === "busy") expect(response.headers.get("Retry-After")).toBe("4");
    const result = await events(response);
    expect(result[0]).toMatchObject({ status, paragraphs: { 0: "Một", 1: "Hai" } });
    expect(result).toHaveLength(status === "busy" ? 1 : 2);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("rejects a wrong Origin, unauthenticated input and an invalid body", async () => {
    expect((await post(undefined, "https://example.test")).status).toBe(403);
    requireActor.mockRejectedValueOnce(new ApiProblem("UNAUTHENTICATED"));
    expect((await post()).status).toBe(401);
    expect((await post({ translationId: null, force: false, actor: id })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["PT429", "AI_DAILY_BUDGET", 503, "AI_UNAVAILABLE"],
    ["PT429", "TRANSLATION_QUOTA", 429, "QUOTA_EXCEEDED"],
    ["PT429", "", 429, "QUOTA_EXCEEDED"],
    ["PT429", "TRANSLATION_RATE", 429, "RATE_LIMITED"],
    ["PT403", "", 403, "FORBIDDEN"],
  ])("maps DB failure %s %s before opening the stream", async (code, details, status, problem) => {
    rpc.mockResolvedValueOnce({ data: { novelId, language: "en", sourceHash: "hash", title: "Dawn", content: "One" } });
    rpc.mockResolvedValueOnce({ data: null, error: { code, details } });
    const response = await post();
    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ code: problem });
  });
});

describe("private translation routes", () => {
  const profile = { novelId, version: 14, enabled: true, useSharedGlossary: false,
    context: "Văn phong cổ", terms: [{ source: "door", target: "Cánh cổng riêng" }] };
  const separator = "*".repeat(24_000);
  const source = { novelId, language: "en", sourceHash: "\\x0012", title: "The Dawn",
    content: "She walked through the door and listened.\n\n" + separator };
  const expiresAt = "2027-01-12T00:00:00+00:00";

  function privatePost(translationId: string | null = null) {
    return postPrivate(new NextRequest(`${origin}/api/v1/me/private-translations/${chapterId}`, {
      method: "POST", body: JSON.stringify({ translationId, force: false }), headers: { Origin: origin },
    }), { params: Promise.resolve({ chapterId }) });
  }

  it("streams the owner's terminology and resumes the same charged job via the private store", async () => {
    const resumedLease = "da9b0791-cc24-4c10-9b04-b9c60b9da0cf";
    const translated = "Một đoạn dịch với Cánh cổng riêng.";
    rpc.mockReset()
      .mockResolvedValueOnce({ data: source })
      .mockResolvedValueOnce({ data: { status: "started", state, leaseToken: lease, nextIndex: 0, profile } })
      .mockResolvedValueOnce({ data: { status: "partial", nextIndex: 1 } })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: source })
      .mockResolvedValueOnce({ data: { status: "resumed", state: { ...state, title: "Bình minh", paragraphs: { 0: translated } },
        leaseToken: resumedLease, nextIndex: 1, profile } })
      .mockResolvedValueOnce({ data: { status: "done" } });

    const started = await privatePost();
    expect(started.headers.get("cache-control")).toBe("private, no-store");
    const first = await events(started);
    expect(first).toContainEqual({ type: "paragraph", index: 0, text: expect.stringContaining("Cánh cổng riêng") });
    expect(first.at(-1)).toEqual({ type: "partial", translationId: id, nextIndex: 1 });
    const resumed = await events(await privatePost(id));
    expect(resumed[0]).toMatchObject({ status: "resumed", nextIndex: 1, paragraphs: { 0: translated } });
    expect(resumed.at(-1)).toEqual({ type: "done", translationId: id });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      "translation_source", "start_private_translation", "save_private_translation_chunk", "close_private_translation_lease",
      "translation_source", "start_private_translation", "save_private_translation_chunk",
    ]);
    expect(rpc).toHaveBeenNthCalledWith(6, "start_private_translation", expect.objectContaining({
      p_translation_id: id, p_actor: actor.userId, p_source_title: source.title,
    }));
    expect(rpc).toHaveBeenNthCalledWith(7, "save_private_translation_chunk", expect.objectContaining({
      p_paragraphs: { 1: separator }, p_lease_token: resumedLease, p_actor: actor.userId,
    }));
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("returns a stale private copy without starting a new job", async () => {
    rpc.mockResolvedValueOnce({ data: source }).mockResolvedValueOnce({
      data: { status: "cached", state: { ...state, isStale: true }, nextIndex: 0 },
    });
    const result = await events(await privatePost());
    expect(result).toEqual([expect.objectContaining({ type: "meta", status: "cached", stale: true })]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it.each([["PRIVATE_TRANSLATION_QUOTA", 429, "QUOTA_EXCEEDED"], ["AI_DAILY_BUDGET", 503, "AI_UNAVAILABLE"]])(
    "maps %s before starting a stream", async (details, status, code) => {
      rpc.mockResolvedValueOnce({ data: source }).mockResolvedValueOnce({ error: { code: "PT429", details } });
      const response = await privatePost();
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toMatchObject({ code });
    },
  );

  function privateRequest(method: "GET" | "DELETE") {
    const handler = method === "GET" ? getPrivate : deletePrivate;
    return handler(new NextRequest(`${origin}/api/v1/me/private-translations/${chapterId}`, {
      method, headers: { Origin: origin },
    }), { params: Promise.resolve({ chapterId }) });
  }

  it("reads and deletes the signed-in actor's copy by chapter with no-store", async () => {
    const stored = { ...state, isStale: true, expiresAt };
    rpc.mockResolvedValueOnce({ data: stored }).mockResolvedValueOnce({ data: null });
    const result = await privateRequest("GET");
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(await result.json()).toEqual(stored);
    const deleted = await privateRequest("DELETE");
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get("cache-control")).toBe("private, no-store");
    expect(rpc.mock.calls).toEqual([
      ["get_private_translation", { p_actor: actor.userId, p_staff_session: false, p_chapter: chapterId }],
      ["delete_private_translation", { p_actor: actor.userId, p_chapter: chapterId }],
    ]);
  });

  it("does not expose hidden copies or allow unauthenticated reads", async () => {
    requireActor.mockRejectedValueOnce(new ApiProblem("UNAUTHENTICATED"));
    rpc.mockResolvedValueOnce({ error: { code: "PT404" } }).mockResolvedValueOnce({ error: { code: "PT404" } });
    for (const [method, status] of [["GET", 401], ["GET", 404], ["DELETE", 404]] as const) {
      const response = await privateRequest(method);
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe("GET translation state", () => {
  it("enforces the IP limit and returns a non-cacheable public state", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(state);
    expect(rpc).toHaveBeenCalledWith("check_public_rate_limit", expect.objectContaining({ p_limit: 30, p_window: 60 }));
    expect(rpc).toHaveBeenCalledWith("translation_state", { p_translation: id, p_actor: null, p_staff_session: false });
  });

  it.each([false, true])("preserves isSourceOutdated=%s on a stale translation", async (isSourceOutdated) => {
    const staleState = { ...state, isSourceOutdated, isStale: true };
    rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: staleState, error: null });
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(staleState);
  });

  it("hides translations outside the viewer's permissions", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: null, error: null });
    expect((await get()).status).toBe(404);
  });
});
