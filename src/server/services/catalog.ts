import "server-only";

import type { PostgrestSingleResponse } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";
import type { Paginated } from "@/lib/contracts";
import {
  chapterPayloadSchema,
  type ChapterPayload,
  type Genre,
  type NovelCard,
  type NovelResult,
  type RankingType,
  type TocItem,
  type TocRange,
} from "@/lib/contracts/catalog";
import type { SearchQuery } from "@/lib/schemas/catalog";
import { uuidSchema } from "@/lib/schemas/common";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { splitParagraphs } from "@/lib/utils/paragraphs";
import { createPublicClient, getCatalogViewer } from "@/server/db/public-client";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";
import { shouldIndexChapter } from "./seo-indexing";

export const CATALOG_CACHE_TAGS = {
  novel: (id: string) => `novel:${id}`,
  novelSlug: (slug: string) => `novel-slug:${slug}`,
  toc: (id: string) => `toc:${id}`,
  chapter: (id: string) => `chapter:${id}`,
  genres: "genres",
  rankings: (type: RankingType) => `rankings:${type}`,
} as const;

type CatalogClient = ReturnType<typeof createPublicClient>;
type CatalogOptions = { includeMature?: boolean };
type GenreLabel = Pick<Genre, "slug" | "name">;
type StatsRow = {
  chapter_count: number;
  translated_chapter_count: number;
  favorite_count: number;
  rating_count: number;
  rating_sum: number;
  view_count: number;
};
type NovelRow = {
  id: string;
  slug: string;
  title: string;
  title_original: string | null;
  cover_path: string | null;
  status: NovelCard["status"];
  source_lang: NovelCard["sourceLang"];
  is_mature: boolean;
  updated_at: string;
  novel_genres: { genres: GenreLabel | null }[];
  novel_stats: StatsRow;
};
type DetailRow = NovelRow & {
  author_name: string | null;
  description: string | null;
  published_at: string | null;
  uploader: { id: string; username: string; display_name: string } | null;
};
type ChapterRow = {
  id: string;
  number: number;
  label: string | null;
  volume: number | null;
  title: string;
  published_at: string | null;
  chapter_translations: { title: string | null }[];
};
type GenreRow = GenreLabel & { description: string | null; sort_order: number };
const cardColumns = `id,slug,title,title_original,cover_path,status,source_lang,is_mature,updated_at,
  novel_genres(genres(slug,name)),novel_stats!inner(
    chapter_count,translated_chapter_count,favorite_count,rating_count,rating_sum,view_count)`;
const chapterColumns = "id,number,label,volume,title,published_at,chapter_translations(title)";
const cursorSchema = z.strictObject({ v: z.number(), i: uuidSchema });
type Cursor = z.infer<typeof cursorSchema>;
const novelIdRowsSchema = z.array(z.object({ id: uuidSchema }));
const searchRowsSchema = z.array(novelIdRowsSchema.element.extend({ sort_value: z.number() }));
const translationFreshnessSchema = z.object({ isStale: z.boolean(), isSourceOutdated: z.boolean() }).nullable();
const chapterRpcSchema = z.object({
  novel: chapterPayloadSchema.shape.novel.omit({ coverUrl: true }).extend({ coverPath: z.string().nullable() }),
  chapter: chapterPayloadSchema.shape.chapter.omit({ paragraphs: true }).extend({ content: z.string() }),
  translation: z.object(chapterPayloadSchema.shape.translation.unwrap().shape)
    .omit({ isStale: true, isSourceOutdated: true }).extend({ provider: z.string().nullable() }).nullable(),
  prev: chapterPayloadSchema.shape.prevNumber,
  next: chapterPayloadSchema.shape.nextNumber,
}).nullable();

function decodeCursor(cursor: string): Cursor {
  try {
    if (cursor.length > 128) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    return cursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

async function read<T>(result: PromiseLike<PostgrestSingleResponse<T>>): Promise<T> {
  const { data, error } = await result;
  if (error !== null) throw error;
  return data;
}

function parseRpc<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("Invalid public catalog RPC response");
  return result.data;
}

function coverUrl(client: CatalogClient, path: string | null): string | null {
  return path === null ? null : client.storage.from("covers").getPublicUrl(path).data.publicUrl;
}

function genreLabels(novel: NovelRow): GenreLabel[] {
  return novel.novel_genres.flatMap(({ genres }) => genres ? [genres] : [])
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function mapCard(client: CatalogClient, novel: NovelRow): NovelCard {
  const stats = novel.novel_stats;
  return {
    id: novel.id,
    slug: novel.slug,
    title: novel.title,
    titleOriginal: novel.title_original,
    coverUrl: coverUrl(client, novel.cover_path),
    genres: genreLabels(novel).map(({ slug }) => slug),
    status: novel.status,
    sourceLang: novel.source_lang,
    chapterCount: stats.chapter_count,
    favoriteCount: stats.favorite_count,
    ratingAvg: stats.rating_count ? Math.round(stats.rating_sum * 100 / stats.rating_count) / 100 : null,
    isMature: novel.is_mature,
    hasVietnamese: novel.source_lang === "vi" || stats.translated_chapter_count > 0,
    updatedAt: novel.updated_at,
  };
}

function mapToc(row: ChapterRow): TocItem {
  return {
    id: row.id,
    number: row.number,
    label: row.label,
    volume: row.volume,
    title: row.chapter_translations[0]?.title ?? row.title,
    publishedAt: row.published_at,
  };
}

function publicChapters(client: CatalogClient, novelId: string) {
  return client.from("chapters").select(chapterColumns).eq("novel_id", novelId)
    .eq("moderation_status", "approved").is("deleted_at", null)
    .eq("chapter_translations.is_canonical", true).eq("chapter_translations.status", "done");
}

interface NovelFilter {
  eq(column: string, value: string | boolean): NovelFilter;
  is(column: string, value: null): NovelFilter;
}

// Kiểu trả về ghi rõ và ép kiểu bên trong: để TypeScript tự suy hoặc so khớp kiểu truy vấn
// Supabase ở hàm generic được export làm `tsc` incremental tràn bộ nhớ.
export function onlyPublicNovels<Query extends object>(query: Query, includeMature: boolean): Query {
  const visible = (query as unknown as NovelFilter)
    .eq("moderation_status", "approved").is("deleted_at", null).eq("author_hidden", false);
  return (includeMature ? visible : visible.eq("is_mature", false)) as unknown as Query;
}

function tagCards(rows: { id: string }[]) {
  if (rows.length > 0) cacheTag(...rows.map(({ id }) => CATALOG_CACHE_TAGS.novel(id)));
}

async function cardsById(client: CatalogClient, ids: string[], includeMature: boolean): Promise<NovelCard[]> {
  if (ids.length === 0) return [];
  const rows = await read(onlyPublicNovels(client.from("novels").select(cardColumns), includeMature).in("id", ids)
    .overrideTypes<NovelRow[], { merge: false }>());
  const byId = new Map(rows.map((row) => [row.id, mapCard(client, row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function searchNovels(query: SearchQuery, opts?: CatalogOptions): Promise<Paginated<NovelCard>> {
  // Validate outside the cache so the API problem survives the cache boundary.
  const after = query.cursor === undefined ? null : decodeCursor(query.cursor);
  if (opts?.includeMature) return searchPage(await createServerSupabaseClient(), query, after, true);
  return getPublicSearchPage(query, after);
}

async function getPublicSearchPage(query: SearchQuery, after: Cursor | null) {
  "use cache";
  if (query.q) cacheLife({ stale: 30, revalidate: 30, expire: 60 });
  else cacheLife("minutes");
  if (query.genres?.length) cacheTag(CATALOG_CACHE_TAGS.genres);
  return searchPage(createPublicClient(), query, after, false);
}

async function searchPage(client: CatalogClient, query: SearchQuery, after: Cursor | null,
  includeMature: boolean): Promise<Paginated<NovelCard>> {
  const genres = query.genres?.length
    ? await read(client.from("genres").select("id").in("slug", query.genres))
    : null;
  if (genres?.length === 0) return { items: [], nextCursor: null };

  const result = await read(client.rpc("search_novels", {
    p_q: query.q || null,
    p_genres: genres?.map(({ id }) => id) ?? null,
    p_status: query.status ?? null,
    p_lang: query.lang ?? null,
    p_vi_only: query.viOnly,
    p_min_chapters: query.minChapters ?? 0,
    p_author: query.author || null,
    p_sort: query.sort,
    p_after_value: after?.v ?? null,
    p_after_id: after?.i ?? null,
    p_limit: query.limit + 1,
    p_include_mature: includeMature,
  }));
  const rows = parseRpc(searchRowsSchema, result);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const nextCursor = last && rows.length > page.length
    ? Buffer.from(JSON.stringify({ v: last.sort_value, i: last.id })).toString("base64url")
    : null;
  if (!includeMature) tagCards(page);
  return { items: await cardsById(client, page.map(({ id }) => id), includeMature), nextCursor };
}

export async function requiresMatureAccess(slug: string): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novelSlug(slug));
  return parseRpc(z.boolean(), await read(getServiceClient().rpc("has_mature_novel", { p_slug: slug })));
}

async function canReadMature(opts?: CatalogOptions): Promise<boolean> {
  return opts === undefined ? (await getCatalogViewer()).includeMature : opts.includeMature === true;
}

export async function getNovel(slug: string, opts?: CatalogOptions): Promise<NovelResult> {
  const result = await getPublicNovel(slug);
  if (result.kind !== "not_found" || !await canReadMature(opts)) return result;
  return readNovel(await createServerSupabaseClient(), slug, true);
}

async function getPublicNovel(slug: string): Promise<NovelResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novelSlug(slug));
  const result = await readNovel(createPublicClient(), slug, false);
  if (result.kind !== "not_found") return result;

  const gone = parseRpc(z.boolean(), await read(getServiceClient().rpc("novel_gone", { p_slug: slug })));
  return gone ? { kind: "gone" } : result;
}

async function readNovel(client: CatalogClient, slug: string, includeMature: boolean): Promise<NovelResult> {
  const columns = `${cardColumns},description,author_name,published_at,
    uploader:profiles!novels_uploader_id_fkey(id,username,display_name)`;
  const row = await read(onlyPublicNovels(client.from("novels").select(columns), includeMature)
    .eq("slug", slug).maybeSingle().overrideTypes<DetailRow | null, { merge: false }>());

  if (!row) {
    const oldSlug = await read(client.from("novel_slug_history").select("novels(id,slug)")
      .eq("old_slug", slug).maybeSingle()
      .overrideTypes<{ novels: { id: string; slug: string } | null } | null, { merge: false }>());
    if (oldSlug?.novels) {
      if (!includeMature) {
        cacheTag(CATALOG_CACHE_TAGS.novel(oldSlug.novels.id), CATALOG_CACHE_TAGS.novelSlug(oldSlug.novels.slug));
      }
      return { kind: "redirect", slug: oldSlug.novels.slug };
    }
    return { kind: "not_found" };
  }

  if (!includeMature) cacheTag(CATALOG_CACHE_TAGS.novel(row.id), CATALOG_CACHE_TAGS.toc(row.id));
  const [first, latest] = await Promise.all([true, false].map((ascending) =>
    read(publicChapters(client, row.id).order("number", { ascending }).limit(1).maybeSingle()
      .overrideTypes<ChapterRow | null, { merge: false }>())));
  return {
    kind: "ok",
    novel: {
      ...mapCard(client, row),
      genres: genreLabels(row),
      description: row.description,
      authorName: row.author_name,
      uploader: row.uploader && { id: row.uploader.id, username: row.uploader.username, displayName: row.uploader.display_name },
      ratingCount: row.novel_stats.rating_count,
      viewCount: row.novel_stats.view_count,
      publishedAt: row.published_at,
      firstChapter: first && mapToc(first),
      latestChapter: latest && mapToc(latest),
    },
  };
}

export async function getToc(slug: string, from: number, to: number, opts?: CatalogOptions): Promise<TocRange | null> {
  const result = await getPublicToc(slug, from, to);
  if (result || !await canReadMature(opts)) return result;
  return readToc(await createServerSupabaseClient(), slug, from, to, true);
}

async function getPublicToc(slug: string, from: number, to: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novelSlug(slug));
  return readToc(createPublicClient(), slug, from, to, false);
}

async function readToc(client: CatalogClient, slug: string, from: number, to: number,
  includeMature: boolean): Promise<TocRange | null> {
  const novel = await read(onlyPublicNovels(client.from("novels").select("id,novel_stats!inner(chapter_count)"), includeMature)
    .eq("slug", slug).maybeSingle()
    .overrideTypes<{ id: string; novel_stats: { chapter_count: number } } | null, { merge: false }>());
  if (!novel) return null;
  if (!includeMature) cacheTag(CATALOG_CACHE_TAGS.novel(novel.id), CATALOG_CACHE_TAGS.toc(novel.id));
  const rows = await read(publicChapters(client, novel.id).gte("number", from).lte("number", to)
    .order("number").overrideTypes<ChapterRow[], { merge: false }>());
  return { items: rows.map(mapToc), total: novel.novel_stats.chapter_count, from, to };
}

export async function getChapter(slug: string, number: number, opts?: CatalogOptions): Promise<ChapterPayload | null> {
  const result = await getPublicChapter(slug, number);
  if (result || !await canReadMature(opts)) return result;
  return readChapter(await createServerSupabaseClient(), slug, number, true);
}

async function getPublicChapter(slug: string, number: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novelSlug(slug));
  return readChapter(createPublicClient(), slug, number, false);
}

async function readChapter(client: CatalogClient, slug: string, number: number,
  includeMature: boolean): Promise<ChapterPayload | null> {
  const row = parseRpc(chapterRpcSchema,
    await read(client.rpc("get_chapter_with_nav", { p_slug: slug, p_number: number })));
  if (!row) return null;
  if (!includeMature) {
    cacheTag(CATALOG_CACHE_TAGS.chapter(row.chapter.id), CATALOG_CACHE_TAGS.novel(row.novel.id),
      CATALOG_CACHE_TAGS.toc(row.novel.id));
  }
  const { coverPath, ...novel } = row.novel;
  const { content, ...chapter } = row.chapter;
  let translation: ChapterPayload["translation"] = null;
  if (row.translation) {
    const freshness = parseRpc(translationFreshnessSchema,
      await read(getServiceClient().rpc("translation_freshness", { p_translation: row.translation.id })))
      ?? { isStale: true, isSourceOutdated: false };
    translation = parseRpc(chapterPayloadSchema.shape.translation.unwrap(), {
      ...row.translation,
      ...freshness,
    });
  }
  return {
    novel: { ...novel, coverUrl: coverUrl(client, coverPath) },
    chapter: { ...chapter, paragraphs: splitParagraphs(content) },
    translation,
    isIndexable: shouldIndexChapter(row.novel.sourceLang, row.translation),
    prevNumber: row.prev,
    nextNumber: row.next,
  };
}

export async function listGenres(): Promise<Genre[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOG_CACHE_TAGS.genres);
  const rows = await read(createPublicClient().from("genres").select("slug,name,description,sort_order")
    .order("sort_order").order("slug").overrideTypes<GenreRow[], { merge: false }>());
  return rows.map(({ sort_order, ...row }) => ({ ...row, sortOrder: sort_order }));
}

export async function getGenre(slug: string): Promise<Genre | null> {
  return (await listGenres()).find((genre) => genre.slug === slug) ?? null;
}

export async function getRankings(type: RankingType, limit: number, opts?: CatalogOptions): Promise<NovelCard[]> {
  if (opts?.includeMature) return readRankings(type, limit, true);
  return getPublicRankings(type, limit);
}

async function getPublicRankings(type: RankingType, limit: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.rankings(type));
  return readRankings(type, limit, false);
}

async function readRankings(type: RankingType, limit: number, includeMature: boolean): Promise<NovelCard[]> {
  if (type !== "featured") {
    const sort = type === "views7d" ? "views" : type;
    return (await searchNovels({ sort, limit, viOnly: false }, { includeMature })).items;
  }

  const client = includeMature ? await createServerSupabaseClient() : createPublicClient();
  const rows = await read(onlyPublicNovels(client.from("novels").select(cardColumns), includeMature)
    .gt("featured_until", new Date().toISOString()).order("featured_until", { ascending: false })
    .order("id", { ascending: false }).limit(limit).overrideTypes<NovelRow[], { merge: false }>());
  if (!includeMature) tagCards(rows);
  return rows.map((row) => mapCard(client, row));
}

export async function getSimilar(slug: string, limit: number, opts?: CatalogOptions): Promise<NovelCard[]> {
  if (opts?.includeMature) return readSimilar(await createServerSupabaseClient(), slug, limit, true);
  return getPublicSimilar(slug, limit);
}

async function getPublicSimilar(slug: string, limit: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novelSlug(slug));
  return readSimilar(createPublicClient(), slug, limit, false);
}

async function readSimilar(client: CatalogClient, slug: string, limit: number,
  includeMature: boolean): Promise<NovelCard[]> {
  const novel = await read(onlyPublicNovels(client.from("novels").select("id"), includeMature).eq("slug", slug).maybeSingle());
  if (!novel) return [];
  if (!includeMature) cacheTag(CATALOG_CACHE_TAGS.novel(novel.id));
  const result = await read(client.rpc("get_similar_novels", {
    p_novel: novel.id,
    p_limit: Math.min(12, limit),
    p_include_mature: includeMature,
  }));
  const rows = parseRpc(novelIdRowsSchema, result);
  if (!includeMature) tagCards(rows);
  return cardsById(client, rows.map(({ id }) => id), includeMature);
}
