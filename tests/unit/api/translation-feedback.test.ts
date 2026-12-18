import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as create } from "@/app/api/v1/translations/[id]/feedback/route";
import { PATCH as edit } from "@/app/api/v1/translations/[id]/paragraphs/[index]/route";
import { PATCH as resolve } from "@/app/api/v1/translation-feedback/[id]/route";
import { GET as list } from "@/app/api/v1/studio/novels/[id]/translation-feedback/route";

const { rpc, filterKeywords, revalidateTag, getClaims } = vi.hoisted(() => ({
  rpc: vi.fn(), filterKeywords: vi.fn(), revalidateTag: vi.fn(), getClaims: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("next/cache", async (original) => ({ ...await original<typeof import("next/cache")>(), revalidateTag }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/moderation/keyword-filter", () => ({ filterKeywords }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "reader" }] }) }) }),
  }),
}));

const id = "a3000000-0000-4000-8000-000000000001";
const chapterId = "a3000000-0000-4000-8000-000000000002";
const sub = "a3000000-0000-4000-8000-000000000003";
const origin = "https://nifi.example";
const route = { params: Promise.resolve({ id }) };
const feedbackPath = `/translations/${id}/feedback`;
const editPath = `/translations/${id}/paragraphs/0`;
const indexRoute = { params: Promise.resolve({ id, index: "0" }) };

function request(path: string, method: string, body?: string, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method, body, headers: { origin: requestOrigin, "content-type": "application/json", "idempotency-key": "feedback-request" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub, aal: "aal1" } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("translation feedback API", () => {
  it.each([["aal1", false], ["aal2", true]])("forwards the %s session to feedback and edit services", async (aal, staffSession) => {
    getClaims.mockResolvedValue({ data: { claims: { sub, aal } } });
    rpc.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: null }).mockResolvedValue({ data: chapterId });
    filterKeywords.mockResolvedValue({ blocked: false, suspicious: false, matches: [] });

    expect((await list(request(`/studio/novels/${id}/translation-feedback`, "GET"), route)).status).toBe(200);
    expect((await resolve(request(`/translation-feedback/${id}`, "PATCH", '{"status":"dismissed"}'), route)).status).toBe(204);
    expect((await edit(request(editPath, "PATCH", '{"text":"Nội dung mới"}'), indexRoute)).status).toBe(204);
    expect(rpc.mock.calls.map(([name, args]) => [name, args.p_staff_session])).toEqual([
      ["list_translation_feedback", staffSession], ["resolve_translation_feedback", staffSession],
      ["check_translation_edit", staffSession], ["edit_translation_paragraph", staffSession],
    ]);
  });

  it("creates feedback and forwards the idempotency key", async () => {
    rpc.mockResolvedValueOnce({ data: id });
    const response = await create(request(feedbackPath, "POST", '{"paragraphIndex":0,"message":"Chưa sát nghĩa"}'), route);
    expect(response.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith("create_translation_feedback", expect.objectContaining({
      p_index: 0, p_idempotency_key: "feedback-request",
    }));
  });

  it.each([["PT429", 429, "RATE_LIMITED"], ["PT400", 400, "VALIDATION_FAILED"]])(
    "maps %s from the feedback RPC to %s", async (code, status, problem) => {
      rpc.mockResolvedValueOnce({ error: { code, details: "3600" } });
      const response = await create(request(feedbackPath, "POST", '{"paragraphIndex":20,"message":"Sai đoạn"}'), route);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code: problem });
      if (status === 429) expect(response.headers.get("retry-after")).toBe("3600");
    },
  );

  it("rejects an invalid Origin before editing or checking keywords", async () => {
    const response = await edit(request(editPath, "PATCH", '{"text":"Thử"}', "https://other.example"), indexRoute);
    expect(response.status).toBe(403);
    expect(filterKeywords).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns 422 and never calls the write RPC for banned edits", async () => {
    rpc.mockResolvedValueOnce({ data: chapterId });
    filterKeywords.mockResolvedValueOnce({ blocked: true, suspicious: false, matches: [] });
    const response = await edit(request(editPath, "PATCH", '{"text":"bị cấm"}'), indexRoute);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "CONTENT_BLOCKED" });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("check_translation_edit", expect.anything());
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("invalidates the chapter immediately after a successful write and passes review status", async () => {
    rpc.mockResolvedValue({ data: chapterId });
    filterKeywords.mockResolvedValueOnce({ blocked: false, suspicious: true, matches: [] });
    const response = await edit(request(editPath, "PATCH", '{"text":"Nội dung mới"}'), indexRoute);
    expect(response.status).toBe(204);
    expect(rpc).toHaveBeenLastCalledWith("edit_translation_paragraph", expect.objectContaining({ p_review: true }));
    expect(revalidateTag).toHaveBeenCalledWith(`chapter:${chapterId}`, { expire: 0 });
  });

  it("keeps studio feedback private and only exposes the reporter's public profile fields", async () => {
    rpc.mockResolvedValueOnce({ data: [{
      id, translationId: id, chapter: { id: chapterId, title: "Một", number: 1 }, paragraphIndex: 0,
      status: "open", message: "Sai thuật ngữ", createdAt: "2026-12-08T09:00:00+00:00", handledAt: null,
      sourceParagraph: "Original", translatedParagraph: "Bản dịch",
      reporter: { username: "docgia", displayName: "Bạn đọc", email: "private@example.test" },
    }] }).mockResolvedValueOnce({ error: { code: "PT403" } });
    const path = `/studio/novels/${id}/translation-feedback?status=open`;
    const response = await list(request(path, "GET"), route);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.items[0].reporter).toEqual({ username: "docgia", displayName: "Bạn đọc" });
    expect(body.items[0].sourceParagraph).toBe("Original");
    expect((await list(request(path, "GET"), route)).status).toBe(403);
  });

  it("only closes or dismisses a report", async () => {
    const path = `/translation-feedback/${id}`;
    expect((await resolve(request(path, "PATCH", '{"status":"open"}'), route)).status).toBe(400);
    rpc.mockResolvedValueOnce({ data: null });
    expect((await resolve(request(path, "PATCH", '{"status":"dismissed"}'), route)).status).toBe(204);
  });
});
