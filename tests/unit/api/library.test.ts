import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as deleteBookmark, PATCH as patchBookmark } from "@/app/api/v1/me/bookmarks/[id]/route";
import { GET as bookmarks, POST as createBookmark } from "@/app/api/v1/me/bookmarks/route";
import { DELETE as deleteFavorite, PUT as putFavorite } from "@/app/api/v1/me/favorites/[novelId]/route";
import { GET as favorites } from "@/app/api/v1/me/favorites/route";
import { DELETE as deleteHistory } from "@/app/api/v1/me/history/[novelId]/route";
import { GET as history } from "@/app/api/v1/me/history/route";
import { POST as progress } from "@/app/api/v1/me/progress/[novelId]/route";
import { GET as recommendations } from "@/app/api/v1/me/recommendations/route";
import { GET as settings, PUT as putSettings } from "@/app/api/v1/me/settings/route";
import { POST as view } from "@/app/api/v1/novels/[slug]/view/route";
import { DEFAULT_READER_SETTINGS } from "@/lib/contracts/library";
import { bookmarkFixtures, favoriteFixtures, historyFixtures } from "@/lib/contracts/fixtures/library";
import * as library from "@/server/services/library";
import { ApiProblem } from "@/server/http/errors";

const { getClaims, rpc, settingsRead } = vi.hoisted(() => ({
  getClaims: vi.fn(), rpc: vi.fn(), settingsRead: vi.fn(),
}));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(), connection: async () => {},
}));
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
vi.mock("@/server/db/rpc", () => ({ rpc }));
vi.mock("@/server/services/library", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/services/library")>(),
  getHistory: vi.fn(),
  getFavorites: vi.fn(),
  getBookmarks: vi.fn(),
  createBookmark: vi.fn(),
  getRecommendations: vi.fn(),
  recordView: vi.fn(),
}));

const origin = "https://nifi.example";
const readerId = "d27198b8-6f09-4c12-9812-188043c1065f";
const { novelId, chapterId } = historyFixtures[0];
const { id: bookmarkId, excerpt } = bookmarkFixtures[0];
const actor = { userId: readerId, roles: ["reader"], aal: "aal1", bannedUntil: null };
const novelParams = { params: Promise.resolve({ novelId }) };
const bookmarkParams = { params: Promise.resolve({ id: bookmarkId }) };
const progressPath = `/me/progress/${novelId}`;
const progressBody = { chapterId, paragraphIndex: 3, percent: 0.5, clientTs: "2026-12-08T18:00:00+07:00" };

function request(path: string, method = "GET", body?: unknown, inputHeaders: HeadersInit = {}) {
  const headers = new Headers({ Origin: origin, "Content-Type": "application/json" });
  new Headers(inputHeaders).forEach((value, key) => headers.set(key, value));
  return new NextRequest(`${origin}/api/v1${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: readerId, aal: "aal1" } }, error: null });
  settingsRead.mockResolvedValue({ data: null, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("personal library API", () => {
  it.each(["text/plain;charset=UTF-8", "application/json"])("accepts progress sent as %s", async (contentType) => {
    const response = await progress(request(progressPath, "POST", progressBody, { "Content-Type": contentType }), novelParams);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("save_progress", {
      p_novel: novelId, p_chapter: chapterId, p_paragraph: 3, p_percent: 0.5, p_client_ts: progressBody.clientTs,
    }, actor);
  });

  it("acknowledges stale progress without retrying or changing the client's timestamp", async () => {
    rpc.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const old = { ...progressBody, clientTs: "2026-12-08T10:59:00Z" };
    expect((await progress(request(progressPath, "POST", progressBody), novelParams)).status).toBe(204);
    expect((await progress(request(progressPath, "POST", old), novelParams)).status).toBe(204);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("save_progress", expect.objectContaining({ p_client_ts: old.clientTs }), actor);
  });

  it("rejects invalid progress and a foreign Origin before calling the write RPC", async () => {
    rpc.mockRejectedValueOnce({ code: "PT404" });
    const forbidden = await progress(request(progressPath, "POST", progressBody, { Origin: "https://wrong.example" }), novelParams);
    const invalid = await progress(request(progressPath, "POST", { ...progressBody, percent: 2 }), novelParams);
    expect(forbidden.status).toBe(403);
    expect(invalid.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    expect((await progress(request(progressPath, "POST", progressBody), novelParams)).status).toBe(404);
  });

  it("requires login for all personal endpoints", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const results = await Promise.all([
      history(request("/me/history"), {}),
      deleteHistory(request(`/me/history/${novelId}`, "DELETE"), novelParams),
      progress(request(progressPath, "POST", progressBody), novelParams),
      favorites(request("/me/favorites"), {}),
      putFavorite(request(`/me/favorites/${novelId}`, "PUT", {}), novelParams),
      deleteFavorite(request(`/me/favorites/${novelId}`, "DELETE"), novelParams),
      bookmarks(request("/me/bookmarks"), {}),
      createBookmark(request("/me/bookmarks", "POST", {}), {}),
      patchBookmark(request(`/me/bookmarks/${bookmarkId}`, "PATCH", { note: null }), bookmarkParams),
      deleteBookmark(request(`/me/bookmarks/${bookmarkId}`, "DELETE"), bookmarkParams),
      settings(request("/me/settings"), {}),
      putSettings(request("/me/settings", "PUT", {}), {}),
      recommendations(request("/me/recommendations"), {}),
    ]);
    for (const response of results) {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("lists history and deletes one or all titles", async () => {
    vi.mocked(library.getHistory).mockResolvedValue({ items: historyFixtures, nextCursor: null });
    const page = await history(request("/me/history?limit=2"), {});
    expect(await page.json()).toEqual({ items: historyFixtures, nextCursor: null });
    expect(page.headers.get("cache-control")).toBe("private, no-store");
    expect(library.getHistory).toHaveBeenCalledWith(actor, { limit: 2 });
    expect((await history(request("/me/history?limit=0"), {})).status).toBe(400);
    expect((await deleteHistory(request(`/me/history/${novelId}`, "DELETE"), novelParams)).status).toBe(204);
    expect((await deleteHistory(request("/me/history/all", "DELETE"), { params: Promise.resolve({ novelId: "all" }) })).status).toBe(204);
    expect(rpc.mock.calls).toEqual([
      ["delete_progress", { p_novel: novelId }, actor],
      ["delete_progress", { p_novel: null }, actor],
    ]);
  });

  it("validates favorite changes and sends the optional notification preference", async () => {
    vi.mocked(library.getFavorites).mockResolvedValue(favoriteFixtures);
    expect(await (await favorites(request("/me/favorites"), {})).json()).toEqual(favoriteFixtures);
    const path = `/me/favorites/${novelId}`;
    expect((await putFavorite(request(path, "PUT", { notifyNewChapter: "yes" }), novelParams)).status).toBe(400);
    expect((await putFavorite(request(path, "PUT", { notifyNewChapter: false }), novelParams)).status).toBe(204);
    expect((await deleteFavorite(request(path, "DELETE"), novelParams)).status).toBe(204);
    expect(rpc.mock.calls).toEqual([
      ["set_favorite", { p_novel: novelId, p_notify: false, p_on: true }, actor],
      ["set_favorite", { p_novel: novelId, p_notify: null, p_on: false }, actor],
    ]);
  });

  it("filters bookmarks by novel, returns a new bookmark, and edits or deletes the owner's bookmark", async () => {
    vi.mocked(library.getBookmarks).mockResolvedValue(bookmarkFixtures);
    vi.mocked(library.createBookmark).mockResolvedValue(bookmarkFixtures[0]);
    const list = await bookmarks(request(`/me/bookmarks?novelId=${novelId}`), {});
    expect(await list.json()).toEqual(bookmarkFixtures);
    expect(library.getBookmarks).toHaveBeenCalledWith(actor, { novelId });
    expect((await bookmarks(request("/me/bookmarks?novelId=invalid"), {})).status).toBe(400);
    expect((await createBookmark(request("/me/bookmarks", "POST", {}), {})).status).toBe(400);
    const created = await createBookmark(request("/me/bookmarks", "POST", { chapterId, paragraphIndex: 0, excerpt }), {});
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual(bookmarkFixtures[0]);

    const path = `/me/bookmarks/${bookmarkId}`;
    expect((await patchBookmark(request(path, "PATCH", { note: null }), bookmarkParams)).status).toBe(204);
    expect((await deleteBookmark(request(path, "DELETE"), bookmarkParams)).status).toBe(204);
    expect(rpc.mock.calls).toEqual([
      ["update_bookmark_note", { p_bookmark: bookmarkId, p_note: null }, actor],
      ["delete_bookmark", { p_bookmark: bookmarkId, p_require_existing: true }, actor],
    ]);
  });

  it("returns 404 for bookmark IDs not owned by the actor and omits raw SQL details", async () => {
    rpc.mockRejectedValue({ code: "PT404", message: "internal bookmark lookup" });
    const path = `/me/bookmarks/${bookmarkId}`;
    const patch = await patchBookmark(request(path, "PATCH", { note: "Changed" }), bookmarkParams);
    const deletion = await deleteBookmark(request(path, "DELETE"), bookmarkParams);
    for (const response of [patch, deletion]) {
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("internal bookmark lookup");
    }
  });

  it("validates settings, accepts a complete reader patch and requires explicit age confirmation", async () => {
    expect(await (await settings(request("/me/settings"), {})).json()).toEqual({
      reader: DEFAULT_READER_SETTINGS, voice: {}, notify: {}, showMature: false,
    });
    expect((await putSettings(request("/me/settings", "PUT", { reader: { fontSize: 99 } }), {})).status).toBe(400);
    expect((await putSettings(request("/me/settings", "PUT", { showMature: true }), {})).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();

    const reader = { ...DEFAULT_READER_SETTINGS, fontSize: 20 };
    settingsRead.mockResolvedValue({ data: { reader, voice: { rate: 1.2 }, notify: {}, show_mature: true }, error: null });
    const patch = await putSettings(
      request("/me/settings", "PUT", { reader, showMature: true }, { "X-Age-Confirmed": "true" }), {},
    );
    expect(patch.status).toBe(200);
    expect(await patch.json()).toEqual({ reader, voice: { rate: 1.2 }, notify: {}, showMature: true });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("update_settings", {
      p_reader: reader, p_show_mature: true, p_birth_year_confirmed: true, p_voice: null, p_notify: null,
    }, actor);
  });

  it("keeps recommendations private for 600 seconds and validates the limit", async () => {
    vi.mocked(library.getRecommendations).mockResolvedValue([]);
    const response = await recommendations(request("/me/recommendations?limit=3"), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(await response.json()).toEqual([]);
    expect((await recommendations(request("/me/recommendations?limit=51"), {})).status).toBe(400);
    expect(library.getRecommendations).toHaveBeenCalledExactlyOnceWith(actor, 3);
  });

  it("records anonymous views and rejects a foreign Origin", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const path = "/novels/p202-long-toc/view";
    const params = { params: Promise.resolve({ slug: "p202-long-toc" }) };
    expect((await view(request(path, "POST"), params)).status).toBe(204);
    expect((await view(request(path, "POST", undefined, { Origin: "https://wrong.example" }), params)).status).toBe(403);
    expect(library.recordView).toHaveBeenCalledExactlyOnceWith(expect.any(NextRequest), "p202-long-toc");
  });

  it("maps a view rate limit to 429", async () => {
    vi.mocked(library.recordView).mockRejectedValue(new ApiProblem("RATE_LIMITED", { retryAfter: 120 }));
    const response = await view(request(`/novels/${novelId}/view`, "POST"), { params: Promise.resolve({ slug: novelId }) });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("120");
  });
});
