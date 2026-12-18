import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/me/history/sync/route";
import { historySyncFixture } from "@/lib/contracts/fixtures/library";

const { getClaims, rpc } = vi.hoisted(() => ({ getClaims: vi.fn(), rpc: vi.fn() }));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: () => ({ data: [{ role: "reader" }], error: null }) }) }),
  }),
}));
vi.mock("@/server/db/rpc", () => ({ rpc }));

const origin = "https://nifi.example";
const userId = "d27198b8-6f09-4c12-9812-188043c1065f";

function request(body = JSON.stringify(historySyncFixture), requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1/me/history/sync`, {
    method: "POST",
    headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    body,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal1" } }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/v1/me/history/sync", () => {
  it.each([0, 1])("returns the RPC count %i for the authenticated user's batch", async (synced) => {
    rpc.mockResolvedValueOnce(synced);

    const response = await POST(request(), {});

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ synced });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("sync_history", { p_items: historySyncFixture.items }, {
      userId, roles: ["reader"], aal: "aal1", bannedUntil: null,
    });
  });

  it("rejects a foreign Origin before authentication or the RPC", async () => {
    const response = await POST(request(undefined, "https://other.example"), {});
    expect(response.status).toBe(403);
    expect(getClaims).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires login", async () => {
    getClaims.mockResolvedValueOnce({ data: null, error: null });

    const response = await POST(request(), {});

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", "{"],
    ["an invalid item", JSON.stringify({ items: [{ ...historySyncFixture.items[0], chapterId: "invalid" }] })],
    ["an oversized batch", JSON.stringify({ items: Array.from({ length: 201 }, () => historySyncFixture.items[0]) })],
  ])("rejects %s before the RPC", async (_label, body) => {
    const response = await POST(request(body), {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps the RPC rate limit to an API problem", async () => {
    rpc.mockRejectedValueOnce({ code: "PT429" });

    const response = await POST(request(), {});

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
    expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" });
  });
});
