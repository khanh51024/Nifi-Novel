import type { HistorySyncInput } from "@/lib/contracts/library";

export const GUEST_HISTORY_KEY = "nifinovel:guest-history:v1";
const MAX_ITEMS = 100;
const INT32_MAX = 2_147_483_647;

const RFC9562_UUID_RE =
  /^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
const NOVEL_SLUG_RE = /^[a-z0-9-]{1,120}$/;
const ISO_DATETIME_OFFSET_RE =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d+))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const GUEST_HISTORY_ITEM_KEYS: ReadonlySet<string> = new Set([
  "novelId",
  "chapterId",
  "paragraphIndex",
  "percent",
  "clientTs",
  "novel",
  "chapter",
]);

export interface GuestHistoryItem {
  novelId: string;
  chapterId: string;
  paragraphIndex: number;
  percent: number;
  clientTs: string;
  novel: {
    id: string;
    slug: string;
    title: string;
    coverUrl: string | null;
  };
  chapter: {
    number: number;
    title: string;
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRfc9562Uuid(value: unknown): value is string {
  return typeof value === "string" && RFC9562_UUID_RE.test(value);
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function isIsoDatetimeWithOffset(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATETIME_OFFSET_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function parseGuestHistoryItem(raw: unknown): GuestHistoryItem | null {
  if (!isPlainRecord(raw)) return null;
  for (const key of Object.keys(raw)) {
    if (!GUEST_HISTORY_ITEM_KEYS.has(key)) return null;
  }

  if (!isRfc9562Uuid(raw.novelId)) return null;
  if (!isRfc9562Uuid(raw.chapterId)) return null;
  if (
    typeof raw.paragraphIndex !== "number" ||
    !Number.isInteger(raw.paragraphIndex) ||
    raw.paragraphIndex < 0 ||
    raw.paragraphIndex > INT32_MAX
  ) {
    return null;
  }
  if (
    typeof raw.percent !== "number" ||
    !Number.isFinite(raw.percent) ||
    raw.percent < 0 ||
    raw.percent > 1
  ) {
    return null;
  }
  if (!isIsoDatetimeWithOffset(raw.clientTs)) return null;

  if (!isPlainRecord(raw.novel)) return null;
  const novel = raw.novel;
  if (!isRfc9562Uuid(novel.id)) return null;
  if (typeof novel.slug !== "string" || !NOVEL_SLUG_RE.test(novel.slug)) {
    return null;
  }
  if (typeof novel.title !== "string") return null;
  if (novel.coverUrl !== null && typeof novel.coverUrl !== "string") {
    return null;
  }

  if (!isPlainRecord(raw.chapter)) return null;
  const chapter = raw.chapter;
  if (
    typeof chapter.number !== "number" ||
    !Number.isInteger(chapter.number) ||
    chapter.number < 1 ||
    chapter.number > INT32_MAX
  ) {
    return null;
  }
  if (typeof chapter.title !== "string") return null;

  return {
    novelId: raw.novelId,
    chapterId: raw.chapterId,
    paragraphIndex: raw.paragraphIndex,
    percent: raw.percent,
    clientTs: raw.clientTs,
    novel: {
      id: novel.id,
      slug: novel.slug,
      title: novel.title,
      coverUrl: novel.coverUrl,
    },
    chapter: {
      number: chapter.number,
      title: chapter.title,
    },
  };
}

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
    const item = parseGuestHistoryItem(entry);
    if (!item) continue;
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
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? mergeEntries(parsed) : [];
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
