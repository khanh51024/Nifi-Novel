import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PUT } from "@/app/api/v1/me/translation-profiles/[novelId]/route";

const { getClaims, rpc } = vi.hoisted(() => ({ getClaims: vi.fn(), rpc: vi.fn() }));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "reader" }], error: null }) }) }),
  }),
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/services/feature-flags", () => ({ getPublicFeatureFlags: async () => ({ maintenance: false }) }));

const origin = "https://nifi.example";
const userId = "d27198b8-6f09-4c12-9812-188043c1065f";
const novelId = "40000000-0000-4000-8000-000000000001";
const route = { params: Promise.resolve({ novelId }) };
const input = { version: 0, context: "Văn phong cổ", enabled: true, terms: [{ source: "Mana", target: "Ma lực" }] };
const profile = { ...input, novelId, version: 23, useSharedGlossary: true };
const rpcArgs = { p_actor: userId, p_novel: novelId, p_staff_session: false };

function request(method: string, body?: unknown, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1/me/translation-profiles/${novelId}`, {
    method, headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal1" } }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("translation profile API", () => {
  it("returns the profile privately and uses null for a missing profile", async () => {
    rpc.mockResolvedValueOnce({ data: profile }).mockResolvedValueOnce({ data: null });
    const found = await GET(request("GET"), route);
    expect(found.status).toBe(200);
    expect(found.headers.get("cache-control")).toBe("private, no-store");
    expect(await found.json()).toEqual(profile);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("get_translation_profile", rpcArgs);
    expect(await (await GET(request("GET"), route)).json()).toBeNull();
  });

  it("replaces a whole profile and forwards only the verified actor", async () => {
    rpc.mockResolvedValue({ data: profile });
    const response = await PUT(request("PUT", input), route);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(profile);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("put_translation_profile", {
      ...rpcArgs, p_version: 0, p_context: input.context, p_enabled: true,
      p_use_shared_glossary: true, p_terms: input.terms,
    });
  });

  it("maps a stale version to a private RFC 9457 conflict", async () => {
    rpc.mockResolvedValue({ error: { code: "PT409", message: "internal detail" } });
    const response = await PUT(request("PUT", { ...input, version: 22 }), route);
    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ type: "/errors/conflict", status: 409 });
  });

  it("deletes the actor's profile and rejects a foreign Origin", async () => {
    rpc.mockResolvedValue({ data: null });
    expect((await DELETE(request("DELETE", undefined, "https://elsewhere.test"), route)).status).toBe(403);
    const response = await DELETE(request("DELETE"), route);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("delete_translation_profile", rpcArgs);
  });

  it("requires login and validates the UUID and strict payload before sending them to Supabase", async () => {
    getClaims.mockResolvedValueOnce({ data: { claims: null }, error: null });
    expect((await GET(request("GET"), route)).status).toBe(401);
    expect((await GET(request("GET"), { params: Promise.resolve({ novelId: "bad" }) })).status).toBe(400);
    expect((await PUT(request("PUT", { ...input, userId }), route)).status).toBe(400);
    expect((await PUT(request("PUT", { ...input, context: "𠮷".repeat(2_001) }), route)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
