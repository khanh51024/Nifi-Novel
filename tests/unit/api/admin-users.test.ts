import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PATCH as patchAnnouncement } from "@/app/api/v1/admin/announcements/[id]/route";
import { GET as getAnnouncements, POST as postAnnouncement } from "@/app/api/v1/admin/announcements/route";
import { POST as postDecision } from "@/app/api/v1/admin/author-requests/[id]/decision/route";
import { GET as getAuthorRequests } from "@/app/api/v1/admin/author-requests/route";
import { PUT as putFeatured } from "@/app/api/v1/admin/novels/[id]/featured/route";
import { PUT as putRole } from "@/app/api/v1/admin/users/[id]/roles/route";
import { PUT as putTrust } from "@/app/api/v1/admin/users/[id]/trust/route";
import { GET as getUsers } from "@/app/api/v1/admin/users/route";
import { adminAuthorRequestFixtures, adminUserFixtures } from "@/lib/contracts/fixtures/admin";
import { communityFixtureId } from "@/lib/contracts/fixtures/community";

const { rpc, getClaims, readRoles, revalidateTag, revalidatePath } = vi.hoisted(() => ({
  rpc: vi.fn(), getClaims: vi.fn(), readRoles: vi.fn(), revalidateTag: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims }, from: () => ({ select: () => ({ eq: readRoles }) }),
  }),
}));

const origin = "https://nifi.example";
const actorId = communityFixtureId(90);
const id = communityFixtureId(91);
const route = { params: Promise.resolve({ id }) };
const [user] = adminUserFixtures;
const [authorRequest] = adminAuthorRequestFixtures;
const banner = {
  title: "Bảo trì", body: "Thông báo bảo trì", level: "warning",
  startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-02T00:00:00Z",
};

function request(path: string, method = "GET", body?: object, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1/admin/${path}`, {
    method, headers: { origin: requestOrigin }, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: actorId, aal: "aal2" } } });
  readRoles.mockResolvedValue({ data: [{ role: "admin" }] });
  rpc.mockResolvedValue({ data: null });
});
afterEach(() => vi.unstubAllEnvs());

it("checks the current role before prompting for MFA and before reading private data", async () => {
  getClaims.mockResolvedValueOnce({ data: null });
  expect((await getUsers(request("users"), {})).status).toBe(401);

  getClaims.mockResolvedValue({ data: { claims: { sub: actorId, aal: "aal1", app_metadata: { roles: ["admin"] } } } });
  for (const role of ["reader", "moderator"]) {
    readRoles.mockResolvedValueOnce({ data: [{ role }] });
    const response = await getUsers(request("users?q=x"), {});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
  }
  const response = await getUsers(request("users?q=x"), {});
  expect(response.status).toBe(403);
  expect(response.headers.get("content-type")).toContain("application/problem+json");
  expect(await response.json()).toMatchObject({ code: "MFA_REQUIRED" });
  expect(rpc).not.toHaveBeenCalled();
});

it("lists users with no cache and projects the public contract plus permitted admin fields", async () => {
  const row = { ...user, avatarUrl: null };
  rpc.mockResolvedValueOnce({ data: [{ ...row, phone: "private" }] });
  const response = await getUsers(request("users?q=%25_&role=reader&limit=3"), {});
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ items: [row], nextCursor: null });
  expect(rpc).toHaveBeenCalledWith("list_admin_users", {
    p_actor: actorId, p_staff_session: true, p_role: "reader", p_q: "%_", p_limit: 3, p_after_at: null, p_after_id: null,
  });
  for (const query of ["q=a", "q=ab&q=cd", "cursor=%2B%2B"]) {
    expect((await getUsers(request(`users?${query}`), {})).status).toBe(400);
  }
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("changes roles with the verified actor and maps the last-admin conflict", async () => {
  const row = { ...user, avatarUrl: null, roles: ["reader", "author"] };
  const input = { role: "author", grant: true };
  rpc.mockResolvedValueOnce({ data: row }).mockResolvedValueOnce({ error: { code: "PT409" } });
  const response = await putRole(request(`users/${id}/roles`, "PUT", input), route);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(row);
  expect(rpc).toHaveBeenCalledWith("set_role", {
    p_actor: actorId, p_staff_session: true, p_user: id, p_role: "author", p_grant: true,
  });
  const last = await putRole(request(`users/${id}/roles`, "PUT", { role: "admin", grant: false }), route);
  expect(last.status).toBe(409);
  expect((await putRole(request("users/id/roles", "PUT", input), { params: Promise.resolve({ id: "id" }) })).status).toBe(400);
});

it("sets trust and rejects a cross-origin write or an out-of-range value", async () => {
  const row = { ...user, avatarUrl: null, trustLevel: 3 };
  const path = `users/${id}/trust`;
  expect((await putTrust(request(path, "PUT", { trustLevel: 3 }, "https://elsewhere.example"), route)).status).toBe(403);
  expect((await putTrust(request(path, "PUT", { trustLevel: 4 }), route)).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: row });
  const response = await putTrust(request(path, "PUT", { trustLevel: 3 }), route);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(row);
  expect(rpc).toHaveBeenCalledWith("set_trust_level", expect.objectContaining({ p_user: id, p_trust_level: 3 }));
});

it("lists author requests by status and requires a reason to reject one", async () => {
  const row = { ...authorRequest, user: { ...authorRequest.user, avatarUrl: null } };
  rpc.mockResolvedValueOnce({ data: [row] });
  const list = await getAuthorRequests(request("author-requests?status=pending"), {});
  expect(list.status).toBe(200);
  expect(await list.json()).toEqual({ items: [row], nextCursor: null });
  expect(rpc).toHaveBeenCalledWith("list_admin_author_requests", expect.objectContaining({ p_status: "pending" }));
  expect((await getAuthorRequests(request("author-requests?status=bad"), {})).status).toBe(400);

  const path = `author-requests/${id}/decision`;
  expect((await postDecision(request(path, "POST", { approve: false, reason: null }), route)).status).toBe(400);
  expect((await postDecision(request(path, "POST", { approve: true, reason: null }), route)).status).toBe(204);
  expect(rpc).toHaveBeenCalledWith("decide_author_request", expect.objectContaining({
    p_request: id, p_approve: true, p_reason: null,
  }));
});

it("lists expired banners and invalidates the public cache after creating or patching one", async () => {
  const created = { ...banner, id };
  const edited = { ...created, endsAt: "2026-12-01T04:00:00Z", body: null };
  rpc.mockResolvedValueOnce({ data: [created] }).mockResolvedValueOnce({ data: created }).mockResolvedValueOnce({ data: edited });
  const list = await getAnnouncements(request("announcements"), {});
  expect(list.status).toBe(200);
  expect(await list.json()).toEqual([created]);
  readRoles.mockResolvedValueOnce({ data: [{ role: "moderator" }] });
  expect((await getAnnouncements(request("announcements"), {})).status).toBe(403);
  expect((await postAnnouncement(request("announcements", "POST", { ...banner, id }), {})).status).toBe(400);
  const creation = await postAnnouncement(request("announcements", "POST", banner), {});
  expect(creation.status).toBe(201);
  expect(await creation.json()).toEqual(created);

  const path = `announcements/${id}`;
  expect((await patchAnnouncement(request(path, "PATCH", {}), route)).status).toBe(400);
  const patch = { endsAt: edited.endsAt, body: null };
  const update = await patchAnnouncement(request(path, "PATCH", patch), route);
  expect(update.status).toBe(200);
  expect(await update.json()).toEqual(edited);
  expect(rpc).toHaveBeenLastCalledWith("update_announcement", expect.objectContaining({ p_announcement: id, p_patch: patch }));
  expect(revalidateTag.mock.calls).toEqual([["announcements", { expire: 0 }], ["announcements", { expire: 0 }]]);
});

it("unpins a novel and refreshes the homepage only after a successful write", async () => {
  const path = `novels/${id}/featured`;
  expect((await putFeatured(request(path, "PUT", { until: "tomorrow" }), route)).status).toBe(400);
  rpc.mockResolvedValueOnce({ error: { code: "PT404" } });
  expect((await putFeatured(request(path, "PUT", { until: null }), route)).status).toBe(404);
  expect(revalidateTag).not.toHaveBeenCalled();
  expect(revalidatePath).not.toHaveBeenCalled();
  expect((await putFeatured(request(path, "PUT", { until: null }), route)).status).toBe(204);
  expect(rpc).toHaveBeenLastCalledWith("set_featured", expect.objectContaining({ p_novel: id, p_until: null }));
  expect(revalidateTag).toHaveBeenCalledWith("rankings:featured", { expire: 0 });
  expect(revalidatePath).toHaveBeenCalledWith("/");
});
