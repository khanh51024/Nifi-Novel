import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/content-status/[type]/[id]/route";
import { ApiProblem } from "@/server/http/errors";

const { requireActor, rpc } = vi.hoisted(() => ({ requireActor: vi.fn(), rpc: vi.fn() }));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/server/auth/get-actor", () => ({ requireActor }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const id = "10000000-0000-4000-8000-000000000001";
const actorId = "10000000-0000-4000-8000-000000000002";

function get(type = "rating", target = id) {
  return GET(new NextRequest("http://localhost:3000/api/v1/content-status/" + type + "/" + target), {
    params: Promise.resolve({ type, id: target }),
  });
}

beforeEach(() => {
  requireActor.mockReset().mockResolvedValue({ userId: actorId, roles: ["reader"], aal: "aal1", bannedUntil: null });
  rpc.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("GET content-status", () => {
  it("returns the same private response for an unavailable target", async () => {
    rpc.mockResolvedValue({ data: { visible: false, reasons: ["NOT_AVAILABLE"] } });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      id, type: "rating", visible: false,
      reasons: [{ code: "NOT_AVAILABLE", queueId: null, canAppeal: false, reason: null }],
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("explain_content_status", {
      p_actor: actorId, p_type: "rating", p_id: id, p_staff_session: false,
    });
  });

  it("requires verified authentication before looking up a target", async () => {
    requireActor.mockRejectedValue(new ApiProblem("UNAUTHENTICATED"));
    const response = await get();
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects unsupported target types and malformed IDs", async () => {
    expect((await get("profile")).status).toBe(400);
    expect((await get("novel", "not-a-uuid")).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps the database rate limit to RFC 9457", async () => {
    rpc.mockResolvedValue({ error: { code: "PT429", message: "slow down" } });
    const response = await get("chapter");
    expect(response.status).toBe(429);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" });
  });
});
