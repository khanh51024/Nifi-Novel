import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/admin/alerts/route";
import { PATCH } from "@/app/api/v1/admin/alerts/[id]/route";
import { opsAlertsFixture } from "@/lib/contracts/fixtures/admin";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getClaims: vi.fn(), readRoles: vi.fn() }));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims: mocks.getClaims }, from: () => ({ select: () => ({ eq: mocks.readRoles }) }),
  }),
}));

const origin = "https://nifi.example";
const actorId = "2cdc62a7-f640-44d0-9169-05f68995613b";
const [alert] = opsAlertsFixture.items;
const route = { params: Promise.resolve({ id: alert.id }) };
const staff = { p_actor: actorId, p_staff_session: true };

function listRequest(query = "") {
  return new NextRequest(`${origin}/api/v1/admin/alerts${query}`);
}

function patchRequest(body: object, id = alert.id) {
  return new NextRequest(`${origin}/api/v1/admin/alerts/${id}`, {
    method: "PATCH", headers: { origin }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: actorId, aal: "aal2" } } });
  mocks.readRoles.mockResolvedValue({ data: [{ role: "admin" }] });
});
afterEach(() => vi.unstubAllEnvs());

it.each(["", "?status=all"])("lists alerts for an aal2 admin with query %s", async (query) => {
  const data = query ? opsAlertsFixture : { items: [alert] };
  mocks.rpc.mockResolvedValueOnce({ data });
  const response = await GET(listRequest(query), {});
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(data);
  expect(mocks.rpc).toHaveBeenCalledWith("list_ops_alerts", { ...staff, p_status: query ? "all" : "open" });
});

it("acknowledges a warning using the verified actor", async () => {
  const acknowledged = { ...alert, acknowledgedBy: actorId, acknowledgedAt: alert.lastSeen };
  mocks.rpc.mockResolvedValueOnce({ data: acknowledged });
  const response = await PATCH(patchRequest({ acknowledged: true }), route);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(acknowledged);
  expect(mocks.rpc).toHaveBeenCalledWith("acknowledge_ops_alert", { ...staff, p_id: alert.id });
});

it("rejects missing sessions and non-admin roles before listing", async () => {
  mocks.getClaims.mockResolvedValueOnce({ data: null });
  mocks.readRoles.mockResolvedValueOnce({ data: [{ role: "moderator" }] });
  expect((await GET(listRequest(), {})).status).toBe(401);
  expect((await GET(listRequest(), {})).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("rejects aal1 acknowledgment and logs only the verified user hash", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.getClaims.mockResolvedValueOnce({ data: { claims: { sub: actorId, aal: "aal1" } } });
  const response = await PATCH(patchRequest({ acknowledged: true }), route);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "MFA_REQUIRED" });
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    level: "warn", event: "api_error", code: "MFA_REQUIRED", route: "/api/v1/admin/alerts",
    status: 403, requestId: response.headers.get("x-request-id"),
    userIdHash: createHash("sha256").update(actorId).digest("hex"),
  }));
});

it("rejects invalid status, UUID, and acknowledgment body before calling the RPC", async () => {
  expect((await GET(listRequest("?status=closed"), {})).status).toBe(400);
  expect((await GET(listRequest("?status=open&status=all"), {})).status).toBe(400);
  expect((await PATCH(patchRequest({ acknowledged: false }), route)).status).toBe(400);
  expect((await PATCH(patchRequest({ acknowledged: true, p_actor: actorId }), route)).status).toBe(400);
  expect((await PATCH(patchRequest({ acknowledged: true }, "invalid"), { params: Promise.resolve({ id: "invalid" }) })).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("propagates the admin rate limit with a retry delay", async () => {
  mocks.rpc.mockResolvedValueOnce({ error: { code: "PT429", details: "10" } });
  const response = await GET(listRequest(), {});
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("10");
  expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" });
});
