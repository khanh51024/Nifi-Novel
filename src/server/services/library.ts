import "server-only";

import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { PostgrestSingleResponse } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Paginated } from "@/lib/contracts";
import { novelSlugSchema, type NovelCard } from "@/lib/contracts/catalog";
import {
  DEFAULT_READER_SETTINGS,
  type Bookmark,
  type BookmarkCreate,
  type FavoriteItem,
  type HistoryItem,
  type HistorySyncInput,
  type ProgressInput,
  type UserSettings,
} from "@/lib/contracts/library";
import {
  legacyNotificationPrefsSchema, notificationPrefsSchema, toStoredNotificationPrefs,
} from "@/lib/contracts/notifications";
import { uuidSchema } from "@/lib/schemas/common";
import { readerSettingsSchema } from "@/lib/schemas/library";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getActor, type Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";

type Client = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type NovelRow = { id: string; slug: string; title: string; cover_path: string | null };
type ChapterRow = { number: number; title: string };
type ProgressRow = {
  novel_id: string;
  chapter_id: string;
  paragraph_index: number;
  percent: number;
  client_ts: string;
  updated_at: string;
  novel: NovelRow | null;
  chapter: ChapterRow | null;
};
type BookmarkRow = {
  id: string;
  novel_id: string;
  chapter_id: string;
  paragraph_index: number;
  excerpt: string;
  note: string | null;
  created_at: string;
  chapter: (ChapterRow & { novel: NovelRow | null }) | null;
};
type CardRow = NovelRow & {
  title_original: string | null;
  status: NovelCard["status"];
  source_lang: NovelCard["sourceLang"];
  is_mature: boolean;
  updated_at: string;
  novel_genres: { genres: { slug: string } | null }[];
  stats: {
    chapter_count: number;
    translated_chapter_count: number;
    favorite_count: number;
    rating_count: number;
    rating_sum: number;
    latest_chapter_at: string | null;
  };
};
type FavoriteRow = {
  novel_id: string;
  notify_new_chapter: boolean;
  created_at: string;
  novel: (CardRow & {
    latest: { number: number }[];
    progress: { percent: number; chapter: { number: number } | null }[];
  }) | null;
};

const novelColumns = "id,slug,title,cover_path";
const chapterColumns = "number,title";
const progressColumns = `novel_id,chapter_id,paragraph_index,percent,client_ts,updated_at,
  novel:novels(${novelColumns}),chapter:chapters(${chapterColumns})`;
const bookmarkColumns = `id,novel_id,chapter_id,paragraph_index,excerpt,note,created_at,
  chapter:chapters(${chapterColumns},novel:novels(${novelColumns}))`;
const cardColumns = `${novelColumns},title_original,status,source_lang,is_mature,updated_at,
  novel_genres(genres(slug)),stats:novel_stats!inner(chapter_count,translated_chapter_count,
    favorite_count,rating_count,rating_sum,latest_chapter_at)`;
const historyCursorSchema = z.strictObject({
  updatedAt: z.iso.datetime({ offset: true }),
  novelId: uuidSchema,
});
const recommendationRowsSchema = z.array(z.object({ id: uuidSchema }));
const vnDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short" });

export function withLibraryApi<Route = unknown>(
  handler: (request: NextRequest, actor: Actor, route: Route) => Promise<Response>,
) {
  return withApi<Route>((request, { actor, route }) => {
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    return handler(request, actor, route);
  }, { auth: true });
}

async function read<T>(result: PromiseLike<PostgrestSingleResponse<T>>): Promise<T> {
  const { data, error } = await result;
  if (error) throw error;
  return data;
}

async function settingsRow(client: Client, actor: Actor) {
  return read(client.from("user_settings").select("reader,voice,notify,show_mature")
    .eq("user_id", actor.userId).maybeSingle());
}

async function personalRead(actor: Actor) {
  const client = await createServerSupabaseClient({ readOnly: true });
  const { data, error } = await client.from("user_settings").select("show_mature")
    .eq("user_id", actor.userId).maybeSingle();
  if (error) throw error;
  return { client, includeMature: data?.show_mature === true };
}

function filterPublicNovel<Query extends { filter(column: string, op: "eq" | "is", value: unknown): unknown }>(
  query: Query, path: string, includeMature: boolean,
): Query {
  query.filter(`${path}moderation_status`, "eq", "approved");
  query.filter(`${path}deleted_at`, "is", null);
  query.filter(`${path}author_hidden`, "eq", false);
  if (!includeMature) query.filter(`${path}is_mature`, "eq", false);
  return query;
}

function novelSummary(client: Client, row: NovelRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    coverUrl: row.cover_path ? client.storage.from("covers").getPublicUrl(row.cover_path).data.publicUrl : null,
  };
}

function novelCard(client: Client, row: CardRow): NovelCard {
  const stats = row.stats;
  return {
    ...novelSummary(client, row),
    titleOriginal: row.title_original,
    genres: row.novel_genres.flatMap(({ genres }) => genres ? [genres.slug] : []).sort(),
    status: row.status,
    sourceLang: row.source_lang,
    chapterCount: stats.chapter_count,
    favoriteCount: stats.favorite_count,
    ratingAvg: stats.rating_count ? Math.round(stats.rating_sum * 100 / stats.rating_count) / 100 : null,
    isMature: row.is_mature,
    hasVietnamese: row.source_lang === "vi" || stats.translated_chapter_count > 0,
    updatedAt: row.updated_at,
  };
}

function historyItem(client: Client, row: ProgressRow): HistoryItem {
  return {
    novelId: row.novel_id,
    chapterId: row.chapter_id,
    paragraphIndex: row.paragraph_index,
    percent: row.percent,
    clientTs: row.client_ts,
    updatedAt: row.updated_at,
    novel: row.novel ? novelSummary(client, row.novel) : null,
    chapter: row.novel ? row.chapter : null,
  };
}

function decodeHistoryCursor(cursor: string) {
  try {
    if (cursor.length > 160) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    return historyCursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

function progressQuery(client: Client, actor: Actor, includeMature: boolean) {
  const query = client.from("reading_progress").select(progressColumns).eq("user_id", actor.userId)
    .eq("chapter.moderation_status", "approved").is("chapter.deleted_at", null);
  return filterPublicNovel(query, "novel.", includeMature);
}

export async function getHistory(
  actor: Actor,
  { cursor, limit = 20 }: { cursor?: string; limit?: number } = {},
): Promise<Paginated<HistoryItem>> {
  const after = cursor === undefined ? null : decodeHistoryCursor(cursor);
  const { client, includeMature } = await personalRead(actor);
  const query = progressQuery(client, actor, includeMature)
    .order("updated_at", { ascending: false }).order("novel_id", { ascending: false }).limit(limit + 1);
  if (after) {
    query.or(`updated_at.lt.${after.updatedAt},and(updated_at.eq.${after.updatedAt},novel_id.lt.${after.novelId})`);
  }
  const rows = await read(query.overrideTypes<ProgressRow[], { merge: false }>());
  const items = rows.slice(0, limit).map((row) => historyItem(client, row));
  const last = items.at(-1);
  const nextCursor = last && rows.length > limit
    ? Buffer.from(JSON.stringify({ updatedAt: last.updatedAt, novelId: last.novelId })).toString("base64url")
    : null;
  return { items, nextCursor };
}

export async function getNovelProgress(actor: Actor, novelId: string): Promise<HistoryItem | null> {
  const { client, includeMature } = await personalRead(actor);
  const row = await read(progressQuery(client, actor, includeMature).eq("novel_id", novelId)
    .maybeSingle().overrideTypes<ProgressRow, { merge: false }>());
  return row ? historyItem(client, row) : null;
}

export async function saveProgress(actor: Actor, novelId: string, input: ProgressInput): Promise<void> {
  await rpc("save_progress", {
    p_novel: novelId,
    p_chapter: input.chapterId,
    p_paragraph: input.paragraphIndex,
    p_percent: input.percent,
    p_client_ts: input.clientTs,
  }, actor);
}

export async function syncHistory(actor: Actor, input: HistorySyncInput): Promise<number> {
  const synced = await rpc("sync_history", { p_items: input.items }, actor);
  if (typeof synced !== "number" || !Number.isInteger(synced) || synced < 0 || synced > input.items.length) {
    throw new ApiProblem("INTERNAL");
  }
  return synced;
}

export async function deleteProgress(actor: Actor, novelId: string | null): Promise<void> {
  await rpc("delete_progress", { p_novel: novelId }, actor);
}

export async function getFavorites(actor: Actor): Promise<FavoriteItem[]> {
  const { client, includeMature } = await personalRead(actor);
  const favorites: FavoriteRow[] = [];
  const batchSize = 100;
  for (let offset = 0; ; offset += batchSize) {
    const query = client.from("favorites").select(`novel_id,notify_new_chapter,created_at,
      novel:novels(${cardColumns},latest:chapters(number),progress:reading_progress(percent,chapter:chapters(number)))`)
      .eq("user_id", actor.userId).eq("novel.progress.user_id", actor.userId)
      .eq("novel.latest.moderation_status", "approved").is("novel.latest.deleted_at", null)
      .eq("novel.progress.chapter.moderation_status", "approved").is("novel.progress.chapter.deleted_at", null)
      .order("number", { referencedTable: "novel.latest", ascending: false })
      .limit(1, { referencedTable: "novel.latest" })
      .order("created_at", { ascending: false }).order("novel_id", { ascending: false })
      .range(offset, offset + batchSize - 1);
    const rows = await read(filterPublicNovel(query, "novel.", includeMature)
      .overrideTypes<FavoriteRow[], { merge: false }>());
    favorites.push(...rows);
    if (rows.length < batchSize) break;
  }
  const latestAt = (favorite: FavoriteRow) => {
    const value = favorite.novel?.stats.latest_chapter_at;
    return value ? Date.parse(value) : Number.MIN_SAFE_INTEGER;
  };
  return favorites.sort((a, b) => latestAt(b) - latestAt(a)).map(({
    novel, novel_id, notify_new_chapter, created_at,
  }) => {
    const latest = novel?.latest[0];
    const progress = novel?.progress[0];
    const readThrough = progress?.chapter
      ? progress.chapter.number - (progress.percent === 1 ? 0 : 1)
      : 0;
    return {
      novelId: novel_id,
      novel: novel ? novelCard(client, novel) : null,
      notifyNewChapter: notify_new_chapter,
      createdAt: created_at,
      hasUnreadChapters: latest !== undefined && latest.number > readThrough,
    };
  });
}

export async function isFavorite(actor: Actor, novelId: string): Promise<boolean> {
  const client = await createServerSupabaseClient({ readOnly: true });
  const row = await read(client.from("favorites").select("novel_id")
    .eq("user_id", actor.userId).eq("novel_id", novelId).maybeSingle());
  return row !== null;
}

export async function setFavorite(actor: Actor, novelId: string, enabled: boolean, notify?: boolean): Promise<void> {
  await rpc("set_favorite", { p_novel: novelId, p_on: enabled, p_notify: notify ?? null }, actor);
}

function bookmarkQuery(client: Client, actor: Actor, includeMature: boolean) {
  const query = client.from("bookmarks").select(bookmarkColumns).eq("user_id", actor.userId)
    .eq("chapter.moderation_status", "approved").is("chapter.deleted_at", null);
  return filterPublicNovel(query, "chapter.novel.", includeMature);
}

function bookmarkItem(client: Client, row: BookmarkRow): Bookmark {
  const novel = row.chapter?.novel;
  return {
    id: row.id,
    novelId: row.novel_id,
    chapterId: row.chapter_id,
    paragraphIndex: row.paragraph_index,
    excerpt: row.excerpt,
    note: row.note,
    createdAt: row.created_at,
    novel: novel ? novelSummary(client, novel) : null,
    chapter: novel && row.chapter ? { number: row.chapter.number, title: row.chapter.title } : null,
  };
}

export async function getBookmarks(actor: Actor, { novelId }: { novelId?: string } = {}): Promise<Bookmark[]> {
  const { client, includeMature } = await personalRead(actor);
  const query = bookmarkQuery(client, actor, includeMature)
    .order("created_at", { ascending: false }).order("id", { ascending: false });
  if (novelId) query.eq("novel_id", novelId);
  const rows = await read(query.overrideTypes<BookmarkRow[], { merge: false }>());
  return rows.map((row) => bookmarkItem(client, row));
}

async function getBookmark(actor: Actor, id: string): Promise<Bookmark> {
  const { client, includeMature } = await personalRead(actor);
  const row = await read(bookmarkQuery(client, actor, includeMature).eq("id", id)
    .maybeSingle().overrideTypes<BookmarkRow, { merge: false }>());
  if (!row) throw new ApiProblem("NOT_FOUND");
  return bookmarkItem(client, row);
}

export async function createBookmark(actor: Actor, input: BookmarkCreate): Promise<Bookmark> {
  const id = await rpc("add_bookmark", {
    p_chapter: input.chapterId,
    p_paragraph: input.paragraphIndex,
    p_excerpt: input.excerpt,
    p_note: input.note ?? null,
  }, actor);
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) throw new Error("Invalid bookmark RPC response");
  return getBookmark(actor, parsed.data);
}

export async function updateBookmarkNote(actor: Actor, id: string, note: string | null): Promise<void> {
  await rpc("update_bookmark_note", { p_bookmark: id, p_note: note }, actor);
}

export async function deleteBookmark(actor: Actor, id: string): Promise<void> {
  await rpc("delete_bookmark", { p_bookmark: id, p_require_existing: true }, actor);
}

const storedNotifySchema = z.object(legacyNotificationPrefsSchema.shape);

export async function getSettings(actor: Actor): Promise<UserSettings> {
  const client = await createServerSupabaseClient({ readOnly: true });
  const row = await settingsRow(client, actor);
  const reader = readerSettingsSchema.safeParse({ ...DEFAULT_READER_SETTINGS, ...row?.reader });
  return {
    reader: reader.data ?? { ...DEFAULT_READER_SETTINGS },
    voice: row?.voice ?? {},
    notify: storedNotifySchema.safeParse(row?.notify).data ?? {},
    showMature: row?.show_mature ?? false,
  };
}

export async function updateSettings(
  actor: Actor, settings: Partial<UserSettings>, ageConfirmed: boolean,
): Promise<UserSettings> {
  if (settings.showMature === true && !ageConfirmed) {
    throw new ApiProblem("VALIDATION_FAILED", { detail: "Cần xác nhận đủ 18 tuổi để xem nội dung 18+." });
  }
  await rpc("update_settings", {
    p_reader: settings.reader ?? null,
    p_voice: settings.voice ?? null,
    p_notify: settings.notify === undefined ? null
      : legacyNotificationPrefsSchema.safeParse(settings.notify).success
        ? storedNotifySchema.parse(settings.notify)
        : toStoredNotificationPrefs(notificationPrefsSchema.parse(settings.notify)),
    p_show_mature: settings.showMature ?? null,
    p_birth_year_confirmed: ageConfirmed,
  }, actor);
  return getSettings(actor);
}

export async function getRecommendations(actor: Actor, limit: number): Promise<NovelCard[]> {
  const { client, includeMature } = await personalRead(actor);
  const result = await read(client.rpc("recommend_for_me", { p_limit: limit }));
  const parsed = recommendationRowsSchema.safeParse(result);
  if (!parsed.success) throw new Error("Invalid recommendation RPC response");
  const ids = parsed.data.map(({ id }) => id);
  if (ids.length === 0) return [];

  const query = client.from("novels").select(cardColumns).in("id", ids);
  const rows = await read(filterPublicNovel(query, "", includeMature)
    .overrideTypes<CardRow[], { merge: false }>());
  const byId = new Map(rows.map((row) => [row.id, novelCard(client, row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get(process.env.VERCEL === "1" ? "x-vercel-forwarded-for" : "x-forwarded-for");
  const ip = forwarded?.split(",").at(-1)?.trim() ?? "";
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip) || ip.includes("%")) return "unknown";
  const normalized = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const hi = parseInt(mapped[1], 16);
  const lo = parseInt(mapped[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function recordView(request: Request, segment: string): Promise<void> {
  const id = uuidSchema.safeParse(segment);
  const reference = id.success ? id.data : novelSlugSchema.parse(segment);
  const ip = clientIp(request);
  const service = getServiceClient();
  const allowed = await read(service.rpc("check_public_rate_limit", {
    p_bucket: "view", p_key_hash: sha256(ip), p_limit: 30, p_window: 60,
  }));
  if (allowed === false) throw new ApiProblem("RATE_LIMITED", { retryAfter: 120 });
  if (allowed !== true) throw new Error("Invalid view rate limit response");

  const actor = await getActor();
  const { client, includeMature } = actor
    ? await personalRead(actor)
    : { client: createPublicClient(), includeMature: false };
  const query = client.from("novels").select("id").eq(id.success ? "id" : "slug", reference);
  const novel = await read(filterPublicNovel(query, "", includeMature).maybeSingle());
  if (!novel) throw new ApiProblem("NOT_FOUND");
  const viewerKey = actor
    ? `user:${actor.userId}`
    : `anon:${sha256(JSON.stringify([ip, request.headers.get("user-agent") ?? "", vnDay.format(new Date())]))}`;
  const recorded = await read(service.rpc("record_view", { p_novel: novel.id, p_viewer_key: viewerKey }));
  if (typeof recorded !== "boolean") throw new Error("Invalid view RPC response");
}
