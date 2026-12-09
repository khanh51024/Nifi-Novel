import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_READER_SETTINGS } from "@/lib/contracts/library";
import type { Actor } from "@/server/auth/get-actor";
import {
  createBookmark, getBookmarks, getFavorites, getHistory, getNovelProgress,
  getRecommendations, getSettings, isFavorite, recordView,
} from "@/server/services/library";

const { sessionClient, publicClient, apiClient, getActor, write, apiFetch } = vi.hoisted(() => ({
  sessionClient: vi.fn(), publicClient: vi.fn(), apiClient: vi.fn(),
  getActor: vi.fn(), write: vi.fn(), apiFetch: vi.fn<typeof fetch>(),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: sessionClient }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: publicClient }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: apiClient }));
vi.mock("@/server/auth/get-actor", () => ({ getActor }));
vi.mock("@/server/db/rpc", () => ({ rpc: write }));

const actor: Actor = {
  userId: "d27198b8-6f09-4c12-9812-188043c1065f", roles: ["reader"], aal: "aal1", bannedUntil: null,
};
const novelId = "1c9d8d6a-5ec0-47a4-b1e4-9d5a976d448a";
const otherId = "1c9d8d6a-5ec0-47a4-b1e4-9d5a976d4480";
const chapterId = "878b36ad-bf57-44df-b987-e1279c8d36a1";
const bookmarkId = "6c080c22-beed-4d36-94b1-4c8da9bc118d";
const updatedAt = "2026-12-08T14:03:00.123456+00:00";
const novel = { id: novelId, slug: "library-test", title: "Nhật ký", cover_path: null };
const chapter = { number: 3, title: "Bến cạn" };
const row = {
  novel_id: novelId, chapter_id: chapterId, paragraph_index: 2, percent: 0.5,
  updated_at: updatedAt, client_ts: updatedAt, novel, chapter,
};
const bookmark = {
  id: bookmarkId, novel_id: novelId, chapter_id: chapterId, paragraph_index: 2, excerpt: "Một đoạn ngắn.",
  note: null, created_at: updatedAt, chapter: { ...chapter, novel },
};
const card = {
  ...novel,
  title_original: "Logbook",
  status: "ongoing",
  source_lang: "en",
  is_mature: false,
  updated_at: updatedAt,
  novel_genres: [{ genres: { slug: "fantasy" } }],
  stats: {
    chapter_count: 5, translated_chapter_count: 1, favorite_count: 2,
    rating_count: 2, rating_sum: 9, latest_chapter_at: updatedAt,
  },
};

function respond(body: unknown) {
  apiFetch.mockResolvedValueOnce(Response.json(body));
}

function searchParams(call: number) {
  return new URL(apiFetch.mock.calls[call][0].toString()).searchParams;
}

function sha256(input: string) {
  return createHash("sha256").update(input).digest("hex");
}

beforeEach(() => {
  vi.resetAllMocks();
  const client = createClient("https://supabase.example", "mock-publishable", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: apiFetch },
  });
  const service = createClient("https://supabase.example", "mock-service", {
    db: { schema: "api" },
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: apiFetch },
  });
  sessionClient.mockResolvedValue(client);
  publicClient.mockReturnValue(client);
  apiClient.mockReturnValue(service);
  getActor.mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("personal library service", () => {
  it("uses an actor-scoped compound history cursor, preserving timestamp precision", async () => {
    respond([{ show_mature: false }]);
    respond([row, { ...row, novel_id: otherId, novel: null, chapter: null }]);
    const first = await getHistory(actor, { limit: 1 });
    expect(first.items).toEqual([{
      novelId, chapterId, paragraphIndex: 2, percent: 0.5, updatedAt, clientTs: updatedAt,
      novel: { id: novelId, slug: novel.slug, title: novel.title, coverUrl: null }, chapter,
    }]);
    expect(sessionClient).toHaveBeenCalledWith({ readOnly: true });
    expect(searchParams(1).get("user_id")).toBe(`eq.${actor.userId}`);
    expect(searchParams(1).get("novel.is_mature")).toBe("eq.false");
    expect(searchParams(1).get("order")).toBe("updated_at.desc,novel_id.desc");

    respond([{ show_mature: false }]);
    respond([{ ...row, novel_id: otherId, novel: null, chapter: null }]);
    const second = await getHistory(actor, { cursor: first.nextCursor!, limit: 1 });
    expect(searchParams(3).get("or")).toBe(
      `(updated_at.lt.${updatedAt},and(updated_at.eq.${updatedAt},novel_id.lt.${novelId}))`,
    );
    expect(second.items[0]).toMatchObject({ novelId: otherId, novel: null, chapter: null });
    expect(second.nextCursor).toBeNull();
    await expect(getHistory(actor, { cursor: "bm90LWpzb24" })).rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
    expect(apiFetch).toHaveBeenCalledTimes(4);
  });

  it("loads only one novel's progress and handles a missing row", async () => {
    respond([{ show_mature: true }]);
    respond([]);
    expect(await getNovelProgress(actor, novelId)).toBeNull();
    expect(searchParams(1).get("novel_id")).toBe(`eq.${novelId}`);
    expect(searchParams(1).get("novel.is_mature")).toBeNull();
  });

  it("maps favorites, keeping removed novels and computing unread chapters", async () => {
    respond([{ show_mature: false }]);
    const defaults = { notify_new_chapter: true, created_at: updatedAt };
    respond([
      { ...defaults, novel_id: novelId, novel: { ...card, latest: [{ number: 5 }], progress: [{ percent: 1, chapter }] } },
      { ...defaults, novel_id: otherId, novel: null },
    ]);
    const items = await getFavorites(actor);
    expect(items).toMatchObject([
      { novelId, hasUnreadChapters: true, novel: { id: novelId, ratingAvg: 4.5, hasVietnamese: true } },
      { novelId: otherId, hasUnreadChapters: false, novel: null },
    ]);
    expect(searchParams(1).get("novel.progress.user_id")).toBe(`eq.${actor.userId}`);
    expect(searchParams(1).get("novel.latest.limit")).toBe("1");

    respond([{ novel_id: novelId }]);
    expect(await isFavorite(actor, novelId)).toBe(true);
    expect(searchParams(2).get("user_id")).toBe(`eq.${actor.userId}`);
    expect(searchParams(2).get("novel_id")).toBe(`eq.${novelId}`);
  });

  it("loads only the reader's bookmarks and hydrates a newly created bookmark by ID", async () => {
    respond([]);
    respond([bookmark]);
    const list = await getBookmarks(actor, { novelId });
    expect(list[0]).toMatchObject({ id: bookmarkId, note: null, chapter, novel: { slug: novel.slug } });
    expect(searchParams(1).get("user_id")).toBe(`eq.${actor.userId}`);
    expect(searchParams(1).get("novel_id")).toBe(`eq.${novelId}`);

    write.mockResolvedValue(bookmarkId);
    respond([]);
    respond([bookmark]);
    expect(await createBookmark(actor, { chapterId, paragraphIndex: 2, excerpt: bookmark.excerpt })).toEqual(list[0]);
    expect(write).toHaveBeenCalledExactlyOnceWith("add_bookmark", {
      p_chapter: chapterId, p_paragraph: 2, p_excerpt: bookmark.excerpt, p_note: null,
    }, actor);
    expect(searchParams(3).get("id")).toBe(`eq.${bookmarkId}`);
  });

  it("fills missing legacy reader defaults", async () => {
    respond([{ reader: { fontSize: 20 }, voice: { rate: 1.2 }, notify: {}, show_mature: false }]);
    expect(await getSettings(actor)).toEqual({
      reader: { ...DEFAULT_READER_SETTINGS, fontSize: 20 }, voice: { rate: 1.2 }, notify: {}, showMature: false,
    });
  });

  it("hydrates recommendations in authenticated RPC order and maps full cards", async () => {
    respond([{ show_mature: false }]);
    respond([{ id: otherId }, { id: novelId }]);
    respond([card, { ...card, id: otherId, slug: "another-title" }]);
    const items = await getRecommendations(actor, 2);
    expect(items.map(({ id }) => id)).toEqual([otherId, novelId]);
    expect(items[1]).toMatchObject({ ratingAvg: 4.5, genres: ["fantasy"], hasVietnamese: true });
    expect(apiFetch.mock.calls[1][0].toString()).toContain("/rest/v1/rpc/recommend_for_me");
    expect(JSON.parse(String(apiFetch.mock.calls[1][1]?.body))).toEqual({ p_limit: 2 });
    expect(searchParams(2).get("is_mature")).toBe("eq.false");
    expect(apiClient).not.toHaveBeenCalled();
  });
});

describe("view tracking", () => {
  const request = new Request("https://nifi.example/api/v1/novels/library-test/view", {
    headers: { "x-vercel-forwarded-for": "::ffff:192.0.2.1", "x-forwarded-for": "192.0.2.2", "user-agent": "Test UA" },
  });
  const body = (call: number) => JSON.parse(String(apiFetch.mock.calls[call][1]?.body));

  it("uses a hashed IP rate bucket and a Vietnamese-local day in guest viewer keys", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T17:01:00Z"));
    respond(true);
    respond([{ id: novelId }]);
    respond(false);
    await recordView(request, novel.slug);
    expect(body(0)).toEqual({
      p_bucket: "view", p_key_hash: sha256("192.0.2.1"), p_limit: 30, p_window: 60,
    });
    expect(searchParams(1).get("slug")).toBe(`eq.${novel.slug}`);
    expect(body(2)).toEqual({
      p_novel: novelId,
      p_viewer_key: `anon:${sha256(JSON.stringify(["192.0.2.1", "Test UA", "2026-12-09"]))}`,
    });
  });

  it("supports UUIDs and counts signed-in views by verified actor", async () => {
    getActor.mockResolvedValue(actor);
    respond(true);
    respond([{ show_mature: true }]);
    respond([{ id: novelId }]);
    respond(true);
    await recordView(request, novelId);
    expect(searchParams(2).get("id")).toBe(`eq.${novelId}`);
    expect(body(3)).toEqual({ p_novel: novelId, p_viewer_key: `user:${actor.userId}` });
  });

  it("stops before looking up the actor or novel when the IP is over limit", async () => {
    respond(false);
    await expect(recordView(request, novel.slug)).rejects.toMatchObject({ kind: "RATE_LIMITED" });
    expect(getActor).not.toHaveBeenCalled();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
