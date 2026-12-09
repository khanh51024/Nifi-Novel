import "server-only";

import type { Paginated } from "@/lib/contracts";
import type { NovelCard } from "@/lib/contracts/catalog";
import type { Bookmark, FavoriteItem, HistoryItem, UserSettings } from "@/lib/contracts/library";
import { novelCardFixtures } from "@/lib/contracts/fixtures/catalog";
import {
  bookmarkFixtures,
  favoriteFixtures,
  historyFixtures,
  settingsFixture,
} from "@/lib/contracts/fixtures/library";
import type { Actor } from "@/server/auth/get-actor";

// STUB(P2-02)
export async function getHistory(
  actor: Actor,
  { cursor, limit = 20 }: { cursor?: string; limit?: number } = {},
): Promise<Paginated<HistoryItem>> {
  void actor;
  const cursorFor = ({ updatedAt, novelId }: HistoryItem) =>
    Buffer.from(JSON.stringify({ updatedAt, novelId })).toString("base64url");
  const boundary = cursor ? historyFixtures.findIndex((item) => cursorFor(item) === cursor) : -1;
  if (cursor && boundary === -1) return { items: [], nextCursor: null };
  const start = boundary + 1;
  const items = historyFixtures.slice(start, start + limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: last && start + items.length < historyFixtures.length ? cursorFor(last) : null,
  };
}

// STUB(P2-02)
export async function getFavorites(actor: Actor): Promise<FavoriteItem[]> {
  void actor;
  return favoriteFixtures;
}

// STUB(P2-02)
export async function isFavorite(actor: Actor, novelId: string): Promise<boolean> {
  return (await getFavorites(actor)).some((item) => item.novelId === novelId);
}

// STUB(P2-02)
export async function getBookmarks(actor: Actor, { novelId }: { novelId?: string } = {}): Promise<Bookmark[]> {
  void actor;
  return novelId ? bookmarkFixtures.filter((item) => item.novelId === novelId) : bookmarkFixtures;
}

// STUB(P2-02)
export async function getSettings(actor: Actor): Promise<UserSettings> {
  void actor;
  return settingsFixture;
}

// STUB(P2-02)
export async function getRecommendations(actor: Actor, limit: number): Promise<NovelCard[]> {
  const { showMature } = await getSettings(actor);
  return novelCardFixtures.filter((novel) => showMature || !novel.isMature).slice(0, limit);
}
