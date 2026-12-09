import { z } from "zod";
import { novelSummarySchema, tocItemSchema } from "@/lib/contracts/catalog";
import type { HistorySyncInput } from "@/lib/contracts/library";
import { historySyncItemSchema } from "@/lib/schemas/library";

export const GUEST_HISTORY_KEY = "nifinovel:guest-history:v1";
const MAX_ITEMS = 100;
const guestHistoryItemSchema = historySyncItemSchema.extend({
  novel: novelSummarySchema,
  chapter: tocItemSchema.pick({ number: true, title: true }),
});
export type GuestHistoryItem = z.infer<typeof guestHistoryItemSchema>;
const storedEntriesSchema = z.array(z.unknown());

function compareClientTs(a: GuestHistoryItem, b: GuestHistoryItem): number {
  const milliseconds = Date.parse(a.clientTs) - Date.parse(b.clientTs);
  if (milliseconds !== 0) return milliseconds;

  // Date.parse truncates sub-millisecond digits in valid ISO timestamps.
  const remainingFraction = (timestamp: string) =>
    timestamp.match(/\.\d{3}(\d+)/)?.[1].replace(/0+$/, "") ?? "";
  const left = remainingFraction(a.clientTs);
  const right = remainingFraction(b.clientTs);
  return left === right ? 0 : left > right ? 1 : -1;
}

function mergeEntries(entries: unknown[]): GuestHistoryItem[] {
  const byNovel = new Map<string, GuestHistoryItem>();
  for (const entry of entries) {
    const parsed = guestHistoryItemSchema.safeParse(entry);
    if (!parsed.success) continue;
    const item = parsed.data;
    if (item.novel.id !== item.novelId) continue;
    const previous = byNovel.get(item.novelId);
    if (!previous || compareClientTs(item, previous) > 0) byNovel.set(item.novelId, item);
  }
  return [...byNovel.values()].sort((a, b) => compareClientTs(b, a)).slice(0, MAX_ITEMS);
}

function read(): GuestHistoryItem[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(GUEST_HISTORY_KEY);
    if (!raw) return [];
    const parsed = storedEntriesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? mergeEntries(parsed.data) : [];
  } catch {
    return [];
  }
}

function write(item: GuestHistoryItem): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(GUEST_HISTORY_KEY, JSON.stringify(mergeEntries([...read(), item])));
  } catch {
    // localStorage may be blocked or full.
  }
}

function toSyncPayload(): HistorySyncInput {
  return {
    items: read().map(({ novelId, chapterId, paragraphIndex, percent, clientTs }) => ({
      novelId, chapterId, paragraphIndex, percent, clientTs,
    })),
  };
}

function clear(novelId?: string): void {
  try {
    if (typeof window === "undefined") return;
    if (novelId === undefined) {
      window.localStorage.removeItem(GUEST_HISTORY_KEY);
      return;
    }
    window.localStorage.setItem(
      GUEST_HISTORY_KEY,
      JSON.stringify(read().filter((item) => item.novelId !== novelId)),
    );
  } catch {
    // localStorage may be blocked.
  }
}

export const guestHistory = { read, write, toSyncPayload, clear };
export { toSyncPayload, clear };
