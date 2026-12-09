import "server-only";

import type { Paginated } from "@/lib/contracts";
import type {
  ChapterPayload,
  Genre,
  NovelCard,
  NovelResult,
  RankingType,
  TocRange,
} from "@/lib/contracts/catalog";
import {
  chapterFixtures,
  genreFixtures,
  novelCardFixtures,
  novelDetailFixtures,
  tocFixtures,
} from "@/lib/contracts/fixtures/catalog";
import type { SearchQuery } from "@/lib/schemas/catalog";

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function cursorFor(v: number, i: string): string {
  return Buffer.from(JSON.stringify({ v, i })).toString("base64url");
}

// STUB(P2-01)
export async function searchNovels(query: SearchQuery): Promise<Paginated<NovelCard>> {
  const q = normalize(query.q ?? "");
  const author = normalize(query.author ?? "");
  const matches = novelCardFixtures.flatMap((novel, index) => {
    const detail = novelDetailFixtures[index];
    const title = normalize(novel.title);
    const original = normalize(novel.titleOriginal ?? "");
    if (q && !title.includes(q) && !original.includes(q)) return [];
    if (query.genres?.length && !query.genres.some((genre) => novel.genres.includes(genre))) return [];
    if (query.status && novel.status !== query.status) return [];
    if (query.lang && novel.sourceLang !== query.lang) return [];
    if (query.viOnly && !novel.hasVietnamese) return [];
    if (novel.chapterCount < (query.minChapters ?? 0)) return [];
    if (author && normalize(detail.authorName ?? "") !== author) return [];

    const updated = Date.parse(novel.updatedAt) / 1000;
    const sortValues = {
      relevance: q ? (title.startsWith(q) || original.startsWith(q) ? 2 : 1) : updated,
      updated,
      new: Date.parse(detail.publishedAt ?? novel.updatedAt) / 1000,
      favorites: novel.favoriteCount,
      views: detail.viewCount,
      trending: novel.favoriteCount + detail.viewCount / 10,
      rating: novel.ratingAvg ?? 0,
    };
    return [{ novel, value: sortValues[query.sort] }];
  }).sort((a, b) => b.value - a.value || b.novel.id.localeCompare(a.novel.id));

  const boundary = query.cursor
    ? matches.findIndex(({ novel, value }) => cursorFor(value, novel.id) === query.cursor)
    : -1;
  if (query.cursor && boundary === -1) return { items: [], nextCursor: null };
  const start = boundary + 1;
  const page = matches.slice(start, start + query.limit);
  const last = page.at(-1);
  return {
    items: page.map(({ novel }) => novel),
    nextCursor: last && start + page.length < matches.length ? cursorFor(last.value, last.novel.id) : null,
  };
}

// STUB(P2-01)
export async function getNovel(slug: string): Promise<NovelResult> {
  if (slug === "nha-ga-cuoi-troi") return { kind: "redirect", slug: novelCardFixtures[0].slug };
  if (slug === "chuyen-tau-da-go") return { kind: "gone" };
  const novel = novelDetailFixtures.find((item) => item.slug === slug);
  return novel ? { kind: "ok", novel } : { kind: "not_found" };
}

// STUB(P2-01)
export async function getToc(slug: string, from: number, to: number): Promise<TocRange | null> {
  const toc = tocFixtures.get(slug);
  return toc
    ? { items: toc.filter(({ number }) => number >= from && number <= to), total: toc.length, from, to }
    : null;
}

// STUB(P2-01)
export async function getChapter(slug: string, number: number): Promise<ChapterPayload | null> {
  return chapterFixtures.find((item) => item.novel.slug === slug && item.chapter.number === number) ?? null;
}

// STUB(P2-01)
export async function listGenres(): Promise<Genre[]> {
  return genreFixtures;
}

// STUB(P2-01)
export async function getGenre(slug: string): Promise<Genre | null> {
  return genreFixtures.find((genre) => genre.slug === slug) ?? null;
}

// STUB(P2-01)
export async function getRankings(type: RankingType, limit: number): Promise<NovelCard[]> {
  if (type === "featured") return novelCardFixtures.slice(0, Math.min(3, limit));
  const sort = type === "views7d" ? "views" : type;
  return (await searchNovels({ sort, limit, viOnly: false })).items;
}

// STUB(P2-01)
export async function getSimilar(slug: string, limit: number): Promise<NovelCard[]> {
  const reference = novelCardFixtures.find((novel) => novel.slug === slug);
  if (!reference) return [];
  return novelCardFixtures
    .filter((novel) => novel.slug !== slug && !novel.isMature)
    .map((novel) => ({
      novel,
      sharedGenres: novel.genres.filter((genre) => reference.genres.includes(genre)).length,
    }))
    .filter(({ sharedGenres }) => sharedGenres > 0)
    .sort((a, b) => b.sharedGenres - a.sharedGenres || b.novel.favoriteCount - a.novel.favoriteCount)
    .slice(0, Math.min(12, limit))
    .map(({ novel }) => novel);
}
