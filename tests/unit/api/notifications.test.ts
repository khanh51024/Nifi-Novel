import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as announcements } from "@/app/api/v1/announcements/route";
import { GET as list } from "@/app/api/v1/me/notifications/route";
import { POST as markRead } from "@/app/api/v1/me/notifications/read/route";
import { GET as countUnread } from "@/app/api/v1/me/notifications/unread-count/route";
import { GET as settings, PUT as putSettings } from "@/app/api/v1/me/settings/route";
import { announcementFixtures } from "@/lib/contracts/fixtures/notifications";
import { notificationPrefsSchema } from "@/lib/contracts/notifications";

const { getClaims, rpc, settingsRead, announcementRead, cacheLife, cacheTag } = vi.hoisted(() => ({
  getClaims: vi.fn(), rpc: vi.fn(), settingsRead: vi.fn(), announcementRead: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));
vi.mock("@/server/db/rpc", () => ({ rpc }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: (table: string) => ({
      select: () => ({
        eq: () => table === "user_roles" ? { data: [{ role: "reader" }], error: null } : { maybeSingle: settingsRead },
      }),
    }),
  }),
}));
vi.mock("@/server/db/public-client", () => ({
  createPublicClient: () => ({ from: () => ({ select: () => ({ order: () => ({ order: announcementRead }) }) }) }),
}));

const origin = "https://nifi.example";
const userId = "d27198b8-6f09-4c12-9812-188043c1065f";
const actor = { userId, roles: ["reader"], aal: "aal1", bannedUntil: null };
const root = "/me/notifications";

function request(path: string, method = "GET", body?: unknown, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/v1${path}`, {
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

describe("notifications API", () => {
  it("applies filters and protects the personal list from caching", async () => {
    rpc.mockResolvedValue([]);
    const response = await list(request(`${root}?type=warning&unreadOnly=true&limit=3`), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ items: [], nextCursor: null });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("list_notifications", {
      p_type: "warning", p_unread_only: true, p_after_id: null, p_after_created_at: null, p_limit: 3,
    }, actor);
  });

  it.each(["?type=unknown", "?unreadOnly=yes", "?limit=51", "?limit=1&limit=2", "?cursor=bad"])(
    "rejects invalid query %s", async (query) => {
      expect((await list(request(root + query), {})).status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("protects the unread count from caching", async () => {
    rpc.mockResolvedValue(7);
    const response = await countUnread(request(`${root}/unread-count`), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ count: 7 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("count_unread_notifications", {}, actor);
  });

  it("requires a session for all personal endpoints", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect((await list(request(root), {})).status).toBe(401);
    expect((await countUnread(request(`${root}/unread-count`), {})).status).toBe(401);
    expect((await markRead(request(`${root}/read`, "POST", { all: true }), {})).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires the same origin and a strict mark-read body", async () => {
    const path = `${root}/read`;
    expect((await markRead(request(path, "POST", { all: true }, "https://outside.example"), {})).status).toBe(403);
    expect((await markRead(request(path, "POST", { ids: [2], all: true }), {})).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([[{ all: true }, null], [{ ids: [2] }, [2]]])("marks notifications read for %j", async (body, ids) => {
    rpc.mockResolvedValue(1);
    const response = await markRead(request(`${root}/read`, "POST", body), {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated: 1 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("mark_notifications_read_checked", { p_ids: ids }, actor);
  });

  it("uses the public cache tag and drops expired banners from cached results", async () => {
    const [active, expired] = announcementFixtures;
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(expired.endsAt!));
    announcementRead.mockResolvedValue({ data: [active, expired], error: null });
    const response = await announcements(request("/announcements"), {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([active]);
    expect(cacheLife).toHaveBeenCalledWith("minutes");
    expect(cacheTag).toHaveBeenCalledWith("announcements");
    expect(getClaims).not.toHaveBeenCalled();
  });

  it("returns a problem if banners cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    announcementRead.mockResolvedValue({ data: null, error: new Error("database error") });
    expect((await announcements(request("/announcements"), {})).status).toBe(500);
  });

  it("round-trips toggles through the settings endpoint using snake_case storage", async () => {
    const notify = { new_chapter: true, comment_reply: false, comment_reaction: true, novel_comment: true };
    settingsRead.mockResolvedValue({ data: { notify, show_mature: false }, error: null });
    const response = await putSettings(request("/me/settings", "PUT", { notify: { commentReply: false } }), {});
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("update_settings", expect.objectContaining({ p_notify: notify }), actor);
    const current = await (await settings(request("/me/settings"), {})).json();
    expect(current.notify).toEqual(notify);
    expect(notificationPrefsSchema.parse(current.notify).commentReply).toBe(false);
  });
});
