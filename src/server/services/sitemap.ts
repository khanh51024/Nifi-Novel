import "server-only";

import type { PostgrestSingleResponse } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { uuidSchema } from "@/lib/schemas/common";
import { createPublicClient } from "@/server/db/public-client";
import { CATALOG_CACHE_TAGS, publicNovels } from "./catalog";

const URL_LIMIT = 50_000;
const BATCH_SIZE = 500;
const MAX_CHAPTER = 2_147_483_647;
const STATIC_PATHS = [
  "/", "/tim-kiem", "/xep-hang", "/tro-giup", "/huong-dan-cong-dong",
  "/dieu-khoan", "/quyen-rieng-tu", "/ban-quyen", "/ban-quyen/yeu-cau-go",
];
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const XML_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";

type PublicClient = ReturnType<typeof createPublicClient>;
type SitemapEntry = { path: string; lastModified?: string };
type NovelWithLastChapter = { id: string; source_lang: string; chapters: { number: number }[] };
type GenreMetadata = { id: number; slug: string };
type TranslationMetadata = { provider: string | null; status: string; updated_at: string };
type ChapterMetadata = {
  number: number;
  updated_at: string;
  chapter_translations: TranslationMetadata[];
};

export function sitemapUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return new URL(path, new URL(base).origin).href;
}

export function shouldIndexChapter(
  sourceLang: string,
  translation: Pick<TranslationMetadata, "provider" | "status"> | undefined,
): boolean {
  return process.env.SEO_INDEX_AI_TRANSLATIONS === "true" || sourceLang === "vi"
    || translation?.status !== "done" || !translation.provider || translation.provider === "human";
}

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function renderSitemap(entries: SitemapEntry[]): string {
  const urls = entries.map(({ path, lastModified }) => {
    const date = lastModified ? `<lastmod>${escapeXml(lastModified)}</lastmod>` : "";
    return `<url><loc>${escapeXml(sitemapUrl(path))}</loc>${date}</url>`;
  });
  return `${XML_HEADER}\n<urlset xmlns="${XML_NAMESPACE}">\n${urls.join("\n")}\n</urlset>\n`;
}

export function renderSitemapIndex(files: string[]): string {
  // Keep each sitemap at the site root so it covers URLs in every public section.
  const sitemaps = files.map((file) =>
    `<sitemap><loc>${escapeXml(sitemapUrl(`/sitemap.xml?file=${encodeURIComponent(file)}`))}</loc></sitemap>`);
  return `${XML_HEADER}\n<sitemapindex xmlns="${XML_NAMESPACE}">\n${sitemaps.join("\n")}\n</sitemapindex>\n`;
}

async function read<T>(query: PromiseLike<PostgrestSingleResponse<T>>): Promise<T> {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

async function* readPages<Row, Key extends string | number>(
  first: Key,
  fetchPage: (after: Key) => Promise<Row[]>,
  cursor: (row: Row) => Key,
) {
  let after = first;
  for (;;) {
    const rows = await fetchPage(after);
    const last = rows.at(-1);
    // PostgREST can cap the response below the requested limit.
    if (!last) return;
    yield rows;
    after = cursor(last);
  }
}

function publicChapters(client: PublicClient, novelId: string) {
  return client.from("chapters").select("number,updated_at,chapter_translations(provider,status,updated_at)")
    .eq("novel_id", novelId).eq("moderation_status", "approved").is("deleted_at", null)
    .not("published_at", "is", null)
    // Match the translation selected by get_chapter_with_nav.
    .neq("chapter_translations.status", "superseded")
    .order("is_canonical", { referencedTable: "chapter_translations", ascending: false })
    .order("created_at", { referencedTable: "chapter_translations", ascending: false })
    .order("id", { referencedTable: "chapter_translations" })
    .limit(1, { referencedTable: "chapter_translations" });
}

function chapterPages(client: PublicClient, novelId: string, after: number, through: number) {
  return readPages(after, (cursor) => read(publicChapters(client, novelId)
    .gt("number", cursor).lte("number", through).order("number").limit(BATCH_SIZE)
    .overrideTypes<ChapterMetadata[], { merge: false }>()), (row) => row.number);
}

export async function getSitemapFiles(): Promise<string[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.genres);

  const client = createPublicClient();
  const files = ["pages.xml"];
  const novels = readPages<NovelWithLastChapter, string>("", (after) => {
    const query = publicNovels(client, "id,source_lang,chapters(number)", false)
      .not("published_at", "is", null).order("id").limit(BATCH_SIZE)
      .eq("chapters.moderation_status", "approved").is("chapters.deleted_at", null)
      .not("chapters.published_at", "is", null)
      .order("number", { referencedTable: "chapters", ascending: false })
      .limit(1, { referencedTable: "chapters" });
    const page = after ? query.gt("id", after) : query;
    return read(page.overrideTypes<NovelWithLastChapter[], { merge: false }>());
  }, (novel) => novel.id);

  for await (const batch of novels) {
    for (const novel of batch) {
      files.push(`${novel.id}-0.xml`);
      // The first file reserves one URL for the novel. Subsequent files use
      // disjoint chapter-number ranges, even when chapters are added or removed.
      const highest = novel.chapters[0]?.number ?? 0;
      const parts = new Set<number>();
      if (highest >= URL_LIMIT) {
        for await (const chapters of chapterPages(client, novel.id, URL_LIMIT - 1, highest)) {
          for (const chapter of chapters) {
            if (shouldIndexChapter(novel.source_lang, chapter.chapter_translations[0])) {
              parts.add(Math.floor(chapter.number / URL_LIMIT));
            }
          }
        }
      }
      for (const part of parts) files.push(`${novel.id}-${part}.xml`);
    }
  }
  return files;
}

async function getPublicPages(): Promise<SitemapEntry[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.genres);

  const client = createPublicClient();
  const entries: SitemapEntry[] = STATIC_PATHS.map((path) => ({ path }));
  const genres = readPages<GenreMetadata, number>(0, (after) => read(client.from("genres")
    .select("id,slug").eq("is_active", true).gt("id", after).order("id").limit(BATCH_SIZE)
    .overrideTypes<GenreMetadata[], { merge: false }>()), (genre) => genre.id);
  for await (const batch of genres) {
    for (const genre of batch) entries.push({ path: `/the-loai/${genre.slug}` });
  }
  return entries;
}

async function getNovelPages(id: string, part: number): Promise<SitemapEntry[] | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_CACHE_TAGS.novel(id), CATALOG_CACHE_TAGS.toc(id));

  const client = createPublicClient();
  const novel = await read(publicNovels(client, "slug,source_lang,updated_at", false)
    .eq("id", id).not("published_at", "is", null).maybeSingle()
    .overrideTypes<{ slug: string; source_lang: string; updated_at: string } | null, { merge: false }>());
  if (!novel) return null;

  const path = `/truyen/${novel.slug}`;
  const entries: SitemapEntry[] = part === 0 ? [{ path, lastModified: novel.updated_at }] : [];
  const end = Math.min((part + 1) * URL_LIMIT - 1, MAX_CHAPTER);
  for await (const batch of chapterPages(client, id, Math.max(0, part * URL_LIMIT - 1), end)) {
    for (const chapter of batch) {
      const translation = chapter.chapter_translations[0];
      if (shouldIndexChapter(novel.source_lang, translation)) {
        const lastModified = translation?.status === "done" && novel.source_lang !== "vi"
          && Date.parse(translation.updated_at) > Date.parse(chapter.updated_at)
          ? translation.updated_at : chapter.updated_at;
        entries.push({ path: `${path}/chuong-${chapter.number}`, lastModified });
      }
    }
  }
  return entries.length ? entries : null;
}

export async function getSitemap(file: string): Promise<SitemapEntry[] | null> {
  if (file === "pages.xml") return getPublicPages();
  const match = /^([a-f0-9-]{36})-(0|[1-9]\d{0,4})\.xml$/.exec(file);
  if (!match || !uuidSchema.safeParse(match[1]).success) return null;
  const part = Number(match[2]);
  if (part * URL_LIMIT > MAX_CHAPTER) return null;
  return getNovelPages(match[1], part);
}

export function xmlResponse(xml: string): Response {
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
