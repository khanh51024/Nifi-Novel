import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  chapterPayloadSchema,
  genreSchema,
  novelCardSchema,
  novelDetailSchema,
  novelPageSchema,
  novelResultSchema,
  tocRangeSchema,
} from "@/lib/contracts/catalog";
import {
  bookmarkSchema,
  favoriteItemSchema,
  historyPageSchema,
  userSettingsSchema,
} from "@/lib/contracts/library";
import {
  chapterFixtures,
  genreFixtures,
  novelCardFixtures,
  novelDetailFixtures,
  tocFixtures,
} from "@/lib/contracts/fixtures/catalog";
import {
  bookmarkFixtures,
  favoriteFixtures,
  historyFixtures,
  historySyncFixture,
  settingsFixture,
} from "@/lib/contracts/fixtures/library";
import { rankingQuerySchema, searchQuerySchema, tocQuerySchema } from "@/lib/schemas/catalog";
import {
  bookmarkCreateSchema,
  bookmarkPatchSchema,
  favoriteInputSchema,
  historySyncInputSchema,
  progressInputSchema,
} from "@/lib/schemas/library";
import { getBookmarks, getFavorites, getHistory, getRecommendations, getSettings, isFavorite } from "@/server/services/library";
import type { Actor } from "@/server/auth/get-actor";

describe("P2 contract fixtures", () => {
  it("matches catalog schemas and preserves chapter indices", () => {
    expect(z.array(novelCardSchema).parse(novelCardFixtures)).toEqual(novelCardFixtures);
    expect(z.array(novelDetailSchema).parse(novelDetailFixtures)).toEqual(novelDetailFixtures);
    expect(z.array(genreSchema).parse(genreFixtures)).toEqual(genreFixtures);
    expect(z.array(chapterPayloadSchema).parse(chapterFixtures)).toEqual(chapterFixtures);
    expect(tocFixtures.get(novelCardFixtures[0].slug)).toHaveLength(300);
    expect(novelCardFixtures.length).toBeGreaterThanOrEqual(8);
    expect(novelCardFixtures.some((item) => item.isMature)).toBe(true);
    expect(novelCardFixtures.some((item) => item.sourceLang === "vi")).toBe(true);
    expect(novelCardFixtures.some((item) => item.coverUrl === null)).toBe(true);
    expect(chapterFixtures[0].translation?.status).toBe("done");
    expect(chapterFixtures[1].translation).toBeNull();
    expect(chapterFixtures[2].translation?.paragraphs[1]).toBeUndefined();
  });

  it("matches library schemas", () => {
    expect(historyPageSchema.parse({ items: historyFixtures, nextCursor: null }).items).toEqual(historyFixtures);
    expect(z.array(favoriteItemSchema).parse(favoriteFixtures)).toEqual(favoriteFixtures);
    expect(z.array(bookmarkSchema).parse(bookmarkFixtures)).toEqual(bookmarkFixtures);
    expect(historySyncInputSchema.parse(historySyncFixture)).toEqual(historySyncFixture);
    expect(userSettingsSchema.parse(settingsFixture)).toEqual(settingsFixture);
  });

  it("validates fixture pages, ranges and chapter navigation against their contracts", () => {
    const firstPage = {
      items: novelCardFixtures.slice(0, 2),
      nextCursor: Buffer.from(JSON.stringify({ v: novelCardFixtures[1].favoriteCount, i: novelCardFixtures[1].id }))
        .toString("base64url"),
    };
    expect(novelPageSchema.parse(firstPage)).toEqual(firstPage);
    const lastPage = { items: novelCardFixtures.slice(2, 4), nextCursor: null };
    expect(novelPageSchema.parse(lastPage)).toEqual(lastPage);

    const { slug } = novelCardFixtures[0];
    const toc = tocFixtures.get(slug)!;
    const range = tocRangeSchema.parse({ total: toc.length, from: 201, to: 400, items: toc.slice(200, 400) });
    expect(range.items).toHaveLength(100);
    expect(range.items[0].number).toBe(201);
    const lastChapter = chapterFixtures.find(({ novel, chapter }) => novel.slug === slug && chapter.number === 300);
    expect(chapterPayloadSchema.parse(lastChapter)).toMatchObject({ prevNumber: 299, nextNumber: null });
    for (const result of [
      { kind: "ok", novel: novelDetailFixtures[0] }, { kind: "redirect", slug },
      { kind: "gone" }, { kind: "not_found" },
    ]) expect(novelResultSchema.parse(result)).toEqual(result);
  });

  it("reads personal data through the service stubs", async () => {
    const actor: Actor = { userId: novelCardFixtures[0].id, roles: ["reader"], aal: "aal1", bannedUntil: null };
    expect(await getHistory(actor)).toEqual({ items: historyFixtures, nextCursor: null });
    const first = historyPageSchema.parse(await getHistory(actor, { limit: 1 }));
    expect(first.items).toEqual(historyFixtures.slice(0, 1));
    expect(first.nextCursor).not.toBeNull();
    expect(await getHistory(actor, { cursor: first.nextCursor ?? undefined, limit: 1 }))
      .toEqual({ items: historyFixtures.slice(1), nextCursor: null });
    expect(await getFavorites(actor)).toEqual(favoriteFixtures);
    expect(await isFavorite(actor, favoriteFixtures[0].novelId)).toBe(true);
    expect(await isFavorite(actor, novelCardFixtures[2].id)).toBe(false);
    expect(await getBookmarks(actor, { novelId: bookmarkFixtures[0].novelId })).toEqual(bookmarkFixtures);
    expect(await getBookmarks(actor, { novelId: novelCardFixtures[2].id })).toEqual([]);
    expect(await getSettings(actor)).toEqual(settingsFixture);
    expect((await getRecommendations(actor, novelCardFixtures.length)).some((item) => item.isMature)).toBe(false);
  });
});

describe("P2 request validation", () => {
  it("coerces catalog queries and rejects malformed input", () => {
    expect(searchQuerySchema.parse({ genres: "tien-hiep,fantasy", viOnly: "false", minChapters: "10" }))
      .toEqual({ genres: ["tien-hiep", "fantasy"], viOnly: false, minChapters: 10, limit: 20, sort: "updated" });
    expect(searchQuerySchema.parse({ viOnly: "1", limit: "50", sort: "rating" }).viOnly).toBe(true);
    for (const input of [
      { q: "a".repeat(201) }, { genres: Array(11).fill("fantasy").join(",") },
      { genres: "fantasy," }, { limit: "0" }, { limit: "51" },
      { limit: "1.5" }, { viOnly: "maybe" }, { lang: "ja" }, { cursor: "a+/=" },
    ]) expect(searchQuerySchema.safeParse(input).success).toBe(false);
    expect(rankingQuerySchema.parse({ type: "views7d", limit: "8" })).toEqual({ type: "views7d", limit: 8 });
    expect(rankingQuerySchema.safeParse({ type: "views" }).success).toBe(false);
  });

  it("limits inclusive TOC ranges to 200 positive chapter numbers", () => {
    expect(tocQuerySchema.parse({})).toEqual({ from: 1, to: 200 });
    expect(tocQuerySchema.parse({ from: "201" })).toEqual({ from: 201, to: 400 });
    expect(tocQuerySchema.parse({ from: "3", to: "202" })).toEqual({ from: 3, to: 202 });
    expect(tocQuerySchema.safeParse({ from: "3", to: "203" }).success).toBe(false);
    expect(tocQuerySchema.safeParse({ from: "3", to: "2" }).success).toBe(false);
    expect(tocQuerySchema.safeParse({ from: "0" }).success).toBe(false);
  });

  it("enforces strict request bodies and the progress and bookmark bounds", () => {
    const { chapterId, clientTs } = historySyncFixture.items[0];
    const progress = { chapterId, paragraphIndex: 0, percent: 1, clientTs };
    expect(progressInputSchema.parse(progress)).toEqual(progress);
    expect(progressInputSchema.safeParse({ ...progress, percent: 1.01 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...progress, paragraphIndex: -1 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...progress, clientTs: "2026-12-08" }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...progress, extra: true }).success).toBe(false);
    expect(favoriteInputSchema.parse({})).toEqual({});
    expect(favoriteInputSchema.safeParse({ notifyNewChapter: "false" }).success).toBe(false);
    expect(bookmarkCreateSchema.safeParse({ chapterId, paragraphIndex: 0, excerpt: "📚".repeat(80) }).success).toBe(true);
    expect(bookmarkCreateSchema.safeParse({ chapterId, paragraphIndex: 0, excerpt: "" }).success).toBe(false);
    expect(bookmarkCreateSchema.safeParse({ chapterId, paragraphIndex: 0, excerpt: "a".repeat(81) }).success).toBe(false);
    expect(bookmarkPatchSchema.parse({ note: null })).toEqual({ note: null });
    expect(bookmarkPatchSchema.safeParse({ note: "a".repeat(301) }).success).toBe(false);
    expect(historySyncInputSchema.safeParse({ items: Array(201).fill(historySyncFixture.items[0]) }).success).toBe(false);
  });
});
