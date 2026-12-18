import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAuthor, POST as postAuthor } from "@/app/api/v1/me/author-request/route";
import { POST as decide } from "@/app/api/v1/mod/takedown-requests/[id]/decision/route";
import { GET as list } from "@/app/api/v1/mod/takedown-requests/route";
import { POST as post } from "@/app/api/v1/takedown-requests/route";
import { authorRequestFixtures, modTakedownFixtures } from "@/lib/contracts/fixtures/takedown";

const { rpc, getClaims, roles, fetchMock } = vi.hoisted(() => ({
  rpc: vi.fn(), getClaims: vi.fn(), roles: vi.fn(), fetchMock: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { getClaims }, from: () => ({ select: () => ({ eq: roles }) }) }),
}));

const origin = "http://localhost:3000";
const [first, , , second] = modTakedownFixtures;
const [pending] = authorRequestFixtures;
const id = first.id;
const actor = pending.id;
const route = { params: Promise.resolve({ id }) };
const input = {
  name: first.name, email: first.email, url: `${origin}/truyen/novel`, novelId: null,
  description: first.description, truthConfirmed: true, turnstileToken: "",
};

function request(path: string, body?: object, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    headers: { origin: requestOrigin },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  getClaims.mockResolvedValue({ data: { claims: { sub: actor, aal: "aal2" } } });
  roles.mockResolvedValue({ data: [{ role: "moderator" }] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /takedown-requests", () => {
  it("accepts a public claim on local origin and returns the email quota as 429", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: id })
      .mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ error: { code: "PT429", details: "600" } });
    const sent = await post(request("/takedown-requests", input), {});
    expect(sent.status).toBe(202);
    expect(await sent.json()).toEqual({ id });
    const limited = await post(request("/takedown-requests", input), {});
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("600");
    expect(getClaims).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a foreign Origin, a foreign target, and a rejected CAPTCHA before RPCs", async () => {
    expect((await post(request("/takedown-requests", input, "https://other.example"), {})).status).toBe(403);
    expect((await post(request("/takedown-requests", { ...input, url: "https://other.example" }), {})).status).toBe(400);
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    fetchMock.mockResolvedValueOnce(Response.json({ success: false }));
    const captcha = await post(request("/takedown-requests", { ...input, turnstileToken: "test-token" }), {});
    expect(captcha.status).toBe(403);
    expect(await captcha.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns 500 without siteverify or RPCs when a public deployment is missing its secret", async () => {
    const publicOrigin = "https://nifi.example";
    vi.stubEnv("APP_ORIGIN", publicOrigin);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await post(request("/takedown-requests", { ...input, url: publicOrigin }, publicOrigin), {});
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "INTERNAL" });
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("staff takedown endpoints", () => {
  const path = "/mod/takedown-requests";

  it("lists filtered claims with a cursor and private cache control", async () => {
    rpc.mockResolvedValueOnce({ data: [first, second] }).mockResolvedValueOnce({ data: [second] });
    const response = await list(request(`${path}?status=open&limit=1`), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const page = await response.json();
    expect(page).toMatchObject({ items: [first], nextCursor: expect.any(String) });
    const next = await list(request(`${path}?status=open&limit=1&cursor=${page.nextCursor}`), {});
    expect(await next.json()).toEqual({ items: [second], nextCursor: null });
    expect(rpc).toHaveBeenLastCalledWith("list_mod_takedowns", {
      p_actor: actor, p_staff_session: true, p_status: "open", p_limit: 1,
      p_after_at: first.createdAt, p_after_id: first.id,
    });
  });

  it("checks the staff role before requiring MFA on both endpoints", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: actor, aal: "aal1" } } });
    roles.mockResolvedValueOnce({ data: [{ role: "reader" }] });
    const forbidden = await list(request(path), {});
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: "FORBIDDEN" });
    const mfa = await decide(request(`${path}/${id}/decision`, { remove: false, note: "Dismissed", novelId: null }), route);
    expect(mfa.status).toBe(403);
    expect(await mfa.json()).toMatchObject({ code: "MFA_REQUIRED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns 204 for a valid dismissal and 400 for an invalid decision", async () => {
    rpc.mockResolvedValueOnce({ data: null });
    const url = `${path}/${id}/decision`;
    expect((await decide(request(url, { remove: false, note: "Dismissed", novelId: null }), route)).status).toBe(204);
    expect(rpc).toHaveBeenCalledWith("handle_takedown", {
      p_actor: actor, p_staff_session: true, p_request: id, p_remove: false, p_note: "Dismissed", p_novel: null,
    });
    expect((await decide(request(url, { remove: true, note: "", novelId: null }), route)).status).toBe(400);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("/me/author-request", () => {
  const path = "/me/author-request";

  it("creates the request, fetches pending status, and surfaces the duplicate conflict", async () => {
    roles.mockResolvedValue({ data: [{ role: "reader" }] });
    rpc.mockResolvedValueOnce({ data: pending }).mockResolvedValueOnce({ data: pending })
      .mockResolvedValueOnce({ error: { code: "PT409" } });
    const body = { message: pending.message };
    const created = await postAuthor(request(path, body), {});
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual(pending);
    const latest = await getAuthor(request(path), {});
    expect(latest.headers.get("cache-control")).toBe("private, no-store");
    expect(await latest.json()).toEqual(pending);
    expect((await postAuthor(request(path, body), {})).status).toBe(409);
  });

  it("rejects unauthenticated reads and writes", async () => {
    getClaims.mockResolvedValue({ data: null });
    expect((await getAuthor(request(path), {})).status).toBe(401);
    expect((await postAuthor(request(path, { message: pending.message }), {})).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
});
