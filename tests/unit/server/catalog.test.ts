import { cacheTag } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { novelDetailSchema, novelPageSchema } from "@/lib/contracts/catalog";
import { searchQuerySchema } from "@/lib/schemas/catalog";
import {
  getChapter, getNovel, getRankings, getSimilar, getToc, requiresMatureAccess, searchNovels,
} from "@/server/services/catalog";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/auth/get-actor", () => ({ getActor: async () => null }));
vi.mock("@/lib/supabase/server", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    createServerSupabaseClient: async () => createClient("https://supabase.example", "sb_publishable_test", {
      accessToken: async () => "member-session",
    }),
  };
});
vi.mock("@/env", () => ({
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  }),
}));

const id = "10000000-0000-4000-8000-000000000001";
const second = "10000000-0000-4000-8000-000000000002";
const chapterId = "20000000-0000-4000-8000-000000000001";
const translationId = "30000000-0000-4000-8000-000000000001";
const date = "2026-12-09T10:00:00+00:00";
const coverPath = `${id}/0123456789abcdef.webp`;
const novelRow = {
  id, slug: "truyen-mau", title: "Truyện mẫu", title_original: "Sample novel", cover_path: coverPath,
  status: "ongoing", source_lang: "en", is_mature: false, updated_at: date,
  novel_genres: [{ genres: { slug: "tien-hiep", name: "Tiên hiệp" } }, { genres: null }],
  novel_stats: { chapter_count: 2, translated_chapter_count: 1, favorite_count: 4, rating_count: 3,
    rating_sum: 14, view_count: 52 },
};
const chapterRow = {
  id: chapterId, number: 2, label: null, volume: null, title: "A chapter", published_at: date,
  chapter_translations: [{ title: "Một chương" }],
};

const fetchMock = vi.fn<typeof fetch>();

function reply(...bodies: unknown[]) {
  for (const body of bodies) fetchMock.mockResolvedValueOnce(Response.json(body));
}

function requestAt(index: number) {
  const [input, init] = fetchMock.mock.calls[index];
  return new Request(input, init);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.mocked(cacheTag).mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("catalog public reads", () => {
  it("maps RPC hits to public cards and round-trips the last item's keyset", async () => {
    reply([{ id: 1 }], [{ id, sort_value: 0.765432 }, { id: second, sort_value: 0.3 }], [novelRow],
      [{ id: 1 }], [{ id: second, sort_value: 0.3 }], [{ ...novelRow, id: second, cover_path: null, source_lang: "vi" }]);
    const query = searchQuerySchema.parse({ q: "truyen mau", genres: "tien-hiep", sort: "relevance", limit: "1" });
    const first = novelPageSchema.parse(await searchNovels(query));
    expect(first.items).toEqual([{
      id, slug: "truyen-mau", title: "Truyện mẫu", titleOriginal: "Sample novel", status: "ongoing",
      coverUrl: `https://supabase.example/storage/v1/object/public/covers/${coverPath}`,
      genres: ["tien-hiep"], sourceLang: "en", isMature: false, hasVietnamese: true,
      updatedAt: date, chapterCount: 2, favoriteCount: 4, ratingAvg: 4.67,
    }]);
    expect(first.nextCursor).toBe(Buffer.from(JSON.stringify({ v: 0.765432, i: id })).toString("base64url"));
    const rpc = requestAt(1);
    expect(new URL(rpc.url).pathname).toBe("/rest/v1/rpc/search_novels");
    expect(rpc.headers.get("apikey")).toBe("sb_publishable_test");
    expect(rpc.headers.get("cookie")).toBeNull();
    expect(await rpc.json()).toMatchObject({
      p_q: "truyen mau", p_genres: [1], p_sort: "relevance", p_after_value: null, p_after_id: null, p_limit: 2,
      p_include_mature: false,
    });
    expect(await searchNovels({ ...query, cursor: first.nextCursor! })).toMatchObject({
      items: [{ id: second, coverUrl: null, hasVietnamese: true }], nextCursor: null,
    });
    expect(await requestAt(4).json()).toMatchObject({ p_after_value: 0.765432, p_after_id: id });
    expect(cacheTag).toHaveBeenCalledWith(`novel:${id}`);
  });

  it.each([
    "bad!",
    Buffer.from("not JSON").toString("base64url"),
    Buffer.from(JSON.stringify({ v: "5", i: id })).toString("base64url"),
    Buffer.from(JSON.stringify({ v: 5, i: "invalid" })).toString("base64url"),
    Buffer.from(`{"v":1e400,"i":"${id}"}`).toString("base64url"),
  ])("rejects an invalid cursor before making a query", async (cursor) => {
    await expect(searchNovels({ viOnly: false, sort: "updated", limit: 2, cursor }))
      .rejects.toMatchObject({ kind: "VALIDATION_FAILED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty page for a filter with no visible genres", async () => {
    reply([]);
    expect(await searchNovels(searchQuerySchema.parse({ genres: "genre-inactive" })))
      .toEqual({ items: [], nextCursor: null });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("maps novel details and first/latest chapters with translated TOC titles", async () => {
    reply([{ ...novelRow, description: "Mô tả", author_name: "A", published_at: date,
      uploader: { id: "5b1c2d3e-4f50-4a61-8b72-9c83d4e5f601", username: "uploader", display_name: "Người đăng" } }],
    [chapterRow], [{ ...chapterRow, number: 5, chapter_translations: [] }]);
    const result = await getNovel("truyen-mau");
    expect(new URL(requestAt(0).url).searchParams.get("select"))
      .toContain("uploader:profiles!novels_uploader_id_fkey(id,username,display_name)");
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") throw new Error("Expected a published novel");
    expect(novelDetailSchema.parse(result.novel)).toMatchObject({
      genres: [{ slug: "tien-hiep", name: "Tiên hiệp" }], authorName: "A", viewCount: 52,
      uploader: { id: "5b1c2d3e-4f50-4a61-8b72-9c83d4e5f601", username: "uploader", displayName: "Người đăng" },
      firstChapter: { number: 2, title: "Một chương" }, latestChapter: { number: 5, title: "A chapter" },
    });
  });

  it("resolves aliases and distinguishes a withdrawn slug from an unknown slug", async () => {
    reply([], [{ novels: { id, slug: "truyen-mau" } }], [], [], true, [], [], false);
    expect(await getNovel("ten-cu")).toEqual({ kind: "redirect", slug: "truyen-mau" });
    expect(await getNovel("da-go")).toEqual({ kind: "gone" });
    expect(await getNovel("khong-co")).toEqual({ kind: "not_found" });
    const tombstone = requestAt(4);
    expect(new URL(tombstone.url).pathname).toBe("/rest/v1/rpc/novel_gone");
    expect(tombstone.headers.get("content-profile")).toBe("api");
    expect(tombstone.headers.get("apikey")).toBe("sb_secret_test");
    expect(cacheTag).toHaveBeenCalledWith(`novel:${id}`, "novel-slug:truyen-mau");
  });

  it("keeps chapter number gaps in TOC ranges and reports the full visible total", async () => {
    reply([{ id, novel_stats: { chapter_count: 5 } }], [chapterRow]);
    expect(await getToc("truyen-mau", 2, 4)).toEqual({
      from: 2, to: 4, total: 5,
      items: [{ id: chapterId, number: 2, label: null, volume: null, title: "Một chương", publishedAt: date }],
    });
    const range = new URL(requestAt(1).url).searchParams;
    expect(range.getAll("number")).toEqual(["gte.2", "lte.4"]);
    expect(range.get("chapter_translations.is_canonical")).toBe("eq.true");
  });

  it("splits source paragraphs, preserves sparse translation indexes and passes through navigation", async () => {
    reply({
      novel: { id, slug: "truyen-mau", title: "Truyện mẫu", coverPath: null, sourceLang: "en", isMature: false },
      chapter: { id: chapterId, novelId: id, number: 2, title: "A chapter", label: null, volume: null,
        publishedAt: date, charCount: 18, content: "First.\r\n \r\nSecond." },
      translation: { id: translationId, title: null, paragraphs: { 1: "Đoạn hai." },
        status: "processing", totalParagraphs: 2, provider: "gemini" },
      prev: 1, next: 5,
    }, null, null);
    expect(await getChapter("truyen-mau", 2)).toMatchObject({
      novel: { id, coverUrl: null }, chapter: { id: chapterId, paragraphs: ["First.", "Second."], publishedAt: date },
      translation: { paragraphs: { 1: "Đoạn hai." }, isStale: true, isSourceOutdated: false },
      prevNumber: 1, nextNumber: 5,
    });
    expect(cacheTag).toHaveBeenCalledWith(`chapter:${chapterId}`, `novel:${id}`, `toc:${id}`);
    const freshness = requestAt(1);
    expect(new URL(freshness.url).pathname).toBe("/rest/v1/rpc/translation_freshness");
    expect(freshness.headers.get("content-profile")).toBe("api");
    expect(freshness.headers.get("cookie")).toBeNull();
    expect(await freshness.json()).toEqual({ p_translation: translationId });
    expect(await getChapter("truyen-mau", 3)).toBeNull();
  });

  it("honors similarity RPC order when hydrating cards from the table", async () => {
    reply([{ id: chapterId }], [{ id: second }, { id }], [novelRow, { ...novelRow, id: second }]);
    expect((await getSimilar("truyen-mau", 25)).map((card) => card.id)).toEqual([second, id]);
    expect(await requestAt(1).json()).toMatchObject({ p_novel: chapterId, p_limit: 12, p_include_mature: false });
  });

  it("uses the seven-day score for views and filters expired featured novels", async () => {
    reply([], [novelRow]);
    expect(await getRankings("views7d", 10)).toEqual([]);
    expect(await requestAt(0).json()).toMatchObject({ p_sort: "views", p_include_mature: false });
    expect(await getRankings("featured", 10)).toMatchObject([{ id }]);
    expect(new URL(requestAt(1).url).searchParams.get("featured_until")).toMatch(/^gt\./);
    expect(new URL(requestAt(1).url).searchParams.get("is_mature")).toBe("eq.false");
  });

  it("uses the authenticated RLS client and SQL opt-in on lists and rankings", async () => {
    const mature = { ...novelRow, id: second, is_mature: true };
    reply([{ id: 1 }], [{ id: second, sort_value: 10 }], [mature],
      [{ id }], [{ id: second }], [mature],
      [{ id: second, sort_value: 10 }], [mature], [mature]);
    const opts = { includeMature: true };
    const query = searchQuerySchema.parse({ genres: "tien-hiep" });
    expect((await searchNovels(query, opts)).items).toMatchObject([{ id: second, isMature: true }]);
    expect(await getSimilar(novelRow.slug, 1, opts)).toMatchObject([{ id: second, isMature: true }]);
    expect(await getRankings("rating", 1, opts)).toMatchObject([{ id: second, isMature: true }]);
    expect(await getRankings("featured", 1, opts)).toMatchObject([{ id: second, isMature: true }]);
    for (const index of [1, 4, 6]) {
      const rpc = requestAt(index);
      expect(rpc.headers.get("authorization")).toBe("Bearer member-session");
      expect(await rpc.json()).toMatchObject({ p_include_mature: true });
    }
    const featured = requestAt(8);
    expect(featured.headers.get("authorization")).toBe("Bearer member-session");
    expect(new URL(featured.url).searchParams.has("is_mature")).toBe(false);
    expect(cacheTag).not.toHaveBeenCalled();
  });

  it("signals an age gate and reads mature details and chapters with the opted-in session", async () => {
    const mature = { ...novelRow, is_mature: true, description: null, author_name: null, published_at: date, uploader: null };
    reply(true, [], [], false, [mature], [chapterRow], [chapterRow], null, {
      novel: { id, slug: novelRow.slug, title: novelRow.title, coverPath: null, sourceLang: "en", isMature: true },
      chapter: { id: chapterId, novelId: id, number: 2, title: "A chapter", label: null, volume: null,
        publishedAt: date, charCount: 6, content: "First." },
      translation: null,
      prev: null, next: null,
    });
    const opts = { includeMature: true };
    expect(await requiresMatureAccess(novelRow.slug)).toBe(true);
    expect(await getNovel(novelRow.slug, opts)).toMatchObject({ kind: "ok", novel: { isMature: true } });
    expect(await getChapter(novelRow.slug, 2, opts)).toMatchObject({ novel: { isMature: true } });
    expect(requestAt(4).headers.get("authorization")).toBe("Bearer member-session");
    expect(requestAt(8).headers.get("authorization")).toBe("Bearer member-session");
  });
});
