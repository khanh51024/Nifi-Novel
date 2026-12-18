import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT as setVisibility } from "@/app/api/v1/mod/comments/[id]/visibility/route";
import { POST as decideQueue } from "@/app/api/v1/mod/queue/[id]/decision/route";
import { GET as getQueue } from "@/app/api/v1/mod/queue/route";
import { POST as decideReport } from "@/app/api/v1/mod/reports/[id]/decision/route";
import { GET as getReports } from "@/app/api/v1/mod/reports/route";
import { POST as ban } from "@/app/api/v1/mod/users/[id]/ban/route";
import { POST as mute } from "@/app/api/v1/mod/users/[id]/mute/route";
import { GET as getUser } from "@/app/api/v1/mod/users/[id]/route";
import { POST as unban } from "@/app/api/v1/mod/users/[id]/unban/route";
import { POST as warn } from "@/app/api/v1/mod/users/[id]/warn/route";
import { POST as appeal } from "@/app/api/v1/moderation/[queueId]/appeal/route";
import { communityFixtureId } from "@/lib/contracts/fixtures/community";
import { modReportFixtures, modUserProfileFixture, queueFixtures } from "@/lib/contracts/fixtures/moderation";

const { rpc, getClaims, roles } = vi.hoisted(() => ({ rpc: vi.fn(), getClaims: vi.fn(), roles: vi.fn() }));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({
  storage: { from: (bucket: string) => ({
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.example/${bucket}/${path}` } }),
  }) },
}) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: roles }) }),
  }),
}));

const origin = "https://nifi.example";
const id = communityFixtureId(100);
const actor = communityFixtureId(101);
const route = { params: Promise.resolve({ id }) };
const approval = { approve: true, reason: null, contentHash: "a".repeat(64) };
const until = "2027-01-01T00:00:00Z";

function request(path: string, method = "GET", body?: object, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { origin: requestOrigin },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: actor, aal: "aal2" } } });
  roles.mockResolvedValue({ data: [{ role: "moderator" }] });
  rpc.mockResolvedValue({ data: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("moderation reads", () => {
  it("requires authentication, MFA and a staff role before querying", async () => {
    getClaims.mockResolvedValueOnce({ data: null });
    expect((await getQueue(request("/mod/queue"), {})).status).toBe(401);
    getClaims.mockResolvedValueOnce({ data: { claims: { sub: actor, aal: "aal1" } } });
    const mfa = await getQueue(request("/mod/queue"), {});
    expect(mfa.status).toBe(403);
    expect(mfa.headers.get("cache-control")).toBe("private, no-store");
    expect(await mfa.json()).toMatchObject({ code: "MFA_REQUIRED" });
    roles.mockResolvedValueOnce({ data: [{ role: "reader" }] });
    const reader = await getQueue(request("/mod/queue"), {});
    expect(reader.status).toBe(403);
    expect(await reader.json()).toMatchObject({ code: "FORBIDDEN" });
    // A reader without MFA is refused for the role, not asked to set up MFA.
    getClaims.mockResolvedValueOnce({ data: { claims: { sub: actor, aal: "aal1" } } });
    roles.mockResolvedValueOnce({ data: [{ role: "reader" }] });
    expect(await (await getQueue(request("/mod/queue"), {})).json()).toMatchObject({ code: "FORBIDDEN" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("filters and pages through the queue with the full ordering key", async () => {
    const [first, second] = queueFixtures;
    rpc.mockResolvedValueOnce({ data: [first, second] }).mockResolvedValueOnce({ data: [second] });
    const response = await getQueue(request("/mod/queue?type=novel&status=rejected&limit=1"), {});
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(result.items).toMatchObject([{ id: first.id, contentHash: first.contentHash }]);
    expect(rpc).toHaveBeenNthCalledWith(1, "list_mod_queue", expect.objectContaining({
      p_actor: actor, p_staff_session: true, p_type: "novel", p_status: "rejected", p_limit: 1,
    }));
    const next = await getQueue(request(`/mod/queue?type=novel&status=rejected&limit=1&cursor=${result.nextCursor}`), {});
    expect(await next.json()).toMatchObject({ items: [{ id: second.id }], nextCursor: null });
    expect(rpc).toHaveBeenNthCalledWith(2, "list_mod_queue", expect.objectContaining({
      p_after_priority: first.priority, p_after_at: first.createdAt, p_after_id: first.id,
    }));
    expect((await getQueue(request(`/mod/queue?type=comment&cursor=${result.nextCursor}`), {})).status).toBe(400);
  });

  it("lists reports without exposing account emails", async () => {
    const [report] = modReportFixtures;
    rpc.mockResolvedValueOnce({ data: [{ ...report, reporter: { ...report.reporter, email: "private@example.test" } }] });
    const response = await getReports(request("/mod/reports?status=open&targetType=comment"), {});
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain("private@example.test");
    expect(rpc).toHaveBeenCalledWith("list_mod_reports", expect.objectContaining({
      p_status: "open", p_type: "comment", p_actor: actor, p_staff_session: true,
    }));
    expect((await getReports(request("/mod/reports?status=open&status=dismissed"), {})).status).toBe(400);
  });

  it("returns the violation history and rejects invalid target IDs", async () => {
    rpc.mockResolvedValueOnce({ data: modUserProfileFixture });
    const response = await getUser(request(`/mod/users/${id}`), route);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ counts: modUserProfileFixture.counts });
    expect(rpc).toHaveBeenCalledWith("get_mod_user", { p_actor: actor, p_user: id, p_staff_session: true });
    expect((await getUser(request("/mod/users/x"), { params: Promise.resolve({ id: "x" }) })).status).toBe(400);
  });
});

const actions = [
  { handler: decideQueue, path: `/mod/queue/${id}/decision`, method: "POST", body: approval,
    name: "decide_moderation", args: { p_queue: id, p_content_hash: approval.contentHash } },
  { handler: decideReport, path: `/mod/reports/${id}/decision`, method: "POST", body: { action: "uphold", note: "Lý do" },
    name: "decide_mod_report", args: { p_report: id, p_action: "uphold", p_note: "Lý do" } },
  { handler: setVisibility, path: `/mod/comments/${id}/visibility`, method: "PUT", body: { visible: false, reason: "Lý do" },
    name: "set_comment_visibility", args: { p_comment: id, p_visible: false, p_reason: "Lý do" } },
  { handler: warn, path: `/mod/users/${id}/warn`, method: "POST", body: { message: "Cảnh cáo" },
    name: "warn_user", args: { p_user: id, p_message: "Cảnh cáo" } },
  { handler: mute, path: `/mod/users/${id}/mute`, method: "POST", body: { until, reason: "Lý do" },
    name: "mute_user", args: { p_user: id, p_until: until } },
  { handler: ban, path: `/mod/users/${id}/ban`, method: "POST", body: { until: null, reason: "Lý do" },
    name: "ban_user", args: { p_user: id, p_until: null } },
  { handler: unban, path: `/mod/users/${id}/unban`, method: "POST", body: undefined,
    name: "unban_user", args: { p_user: id } },
];

describe("moderation writes", () => {
  it.each(actions)("$name passes the verified actor and rejects unexpected fields", async ({ handler, path, method, body, name, args }) => {
    if (name === "ban_user") roles.mockResolvedValue({ data: [{ role: "admin" }] });
    const response = await handler(request(path, method, body), route);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(rpc).toHaveBeenCalledWith(name, expect.objectContaining({ ...args, p_actor: actor, p_staff_session: true }));
    expect((await handler(request(path, method, { ...body, actorId: id }), route)).status).toBe(400);
    expect((await handler(request(path, method, body, "https://elsewhere.example"), route)).status).toBe(403);
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("accepts unban with an empty request body or an empty JSON object", async () => {
    for (const body of ["", "{}"]) {
      const response = await unban(new NextRequest(`${origin}/api/v1/mod/users/${id}/unban`, {
        method: "POST", body, headers: { origin, "content-type": "application/json" },
      }), route);
      expect(response.status).toBe(204);
    }
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("returns 409 and prompts a reload when the reviewed content changed", async () => {
    rpc.mockResolvedValue({ error: { code: "PT409", message: "Nội dung đã thay đổi sau khi bạn mở, hãy tải lại" } });
    const response = await decideQueue(request(`/mod/queue/${id}/decision`, "POST", approval), route);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ detail: expect.stringContaining("tải lại") });
  });

  it("maps a missing comment to 404 and a sanction above staff limits to 403", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PT404" } }).mockResolvedValueOnce({ error: { code: "PT403" } });
    expect((await setVisibility(request(`/mod/comments/${id}/visibility`, "PUT", { visible: true, reason: "Lý do" }), route)).status).toBe(404);
    expect((await ban(request(`/mod/users/${id}/ban`, "POST", { until: null, reason: "Lý do" }), route)).status).toBe(403);
  });

  it("accepts a reader's appeal at aal1 and reports a duplicate", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: actor, aal: "aal1" } } });
    roles.mockResolvedValue({ data: [{ role: "reader" }] });
    rpc.mockResolvedValueOnce({ data: id }).mockResolvedValueOnce({ error: { code: "PT409" } });
    const submit = () => appeal(request(`/moderation/${id}/appeal`, "POST", { message: "  Xem lại giúp tôi  " }),
      { params: Promise.resolve({ queueId: id }) });
    const response = await submit();
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ queueId: id });
    expect(rpc).toHaveBeenCalledWith("appeal", { p_actor: actor, p_queue: id, p_message: "Xem lại giúp tôi" });
    expect((await submit()).status).toBe(409);
  });
});
