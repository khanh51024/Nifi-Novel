import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/me/translation-quota/route";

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

const userId = "d27198b8-6f09-4c12-9812-188043c1065f";
const quota = {
  charsUsed: 200, charsLimit: 300_000, privateChaptersUsed: 1, privateChaptersLimit: 20,
  privateTranslationEnabled: true, resetsAt: "2026-12-25T17:00:00+00:00",
};

function request() {
  return GET(new NextRequest("https://nifi.example/api/v1/me/translation-quota"), undefined);
}

beforeEach(() => {
  vi.resetAllMocks();
  getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal1" } }, error: null });
});

describe("translation quota API", () => {
  it("returns 401 without a verified session", async () => {
    getClaims.mockResolvedValueOnce({ data: { claims: null }, error: null });
    const response = await request();
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([true, false])("returns the private quota with private translation enabled=%s", async (enabled) => {
    const data = { ...quota, privateTranslationEnabled: enabled };
    rpc.mockResolvedValueOnce({ data: { ...data, systemCharsLimit: 20_000_000 } });
    const response = await request();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(data);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("get_translation_quota", { p_actor: userId });
  });

  it("maps an RPC read limit to an RFC 9457 response", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PT429", message: "internal detail" } });
    const response = await request();
    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("retry-after")).toBe("60");
    expect(await response.json()).toMatchObject({ type: "/errors/rate-limited", status: 429, code: "RATE_LIMITED" });
  });

  it("returns an internal problem for invalid quota data", async () => {
    rpc.mockResolvedValueOnce({ data: { ...quota, charsUsed: -1 } });
    const response = await request();
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ status: 500, code: "INTERNAL" });
  });
});
