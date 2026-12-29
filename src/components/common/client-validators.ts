import type { PublicFeatureFlags } from "@/lib/contracts/config"
import type { Announcement, UnreadCount } from "@/lib/contracts/notifications"

const RFC9562_UUID_RE =
  /^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/

// Matches Zod v4 z.iso.datetime({ offset: true }): YYYY-MM-DDTHH:MM:SS[.frac](Z|[+-]HH:MM)
const ISO_DATETIME_OFFSET_RE =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d+))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

const PUBLIC_FLAGS_KEYS: ReadonlySet<string> = new Set([
  "maintenance",
  "giphy",
])

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function hasOnlyKeys(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>
): boolean {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return false
  }
  return true
}

export function isRfc9562Uuid(value: unknown): value is string {
  return typeof value === "string" && RFC9562_UUID_RE.test(value)
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28
    case 4:
    case 6:
    case 9:
    case 11:
      return 30
    default:
      return 31
  }
}

export function isIsoDatetimeWithOffset(value: unknown): value is string {
  if (typeof value !== "string") return false
  const match = ISO_DATETIME_OFFSET_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12) return false
  return day >= 1 && day <= daysInMonth(year, month)
}

export function parsePublicFeatureFlags(
  raw: unknown
): PublicFeatureFlags | null {
  if (!isPlainRecord(raw)) return null
  if (!hasOnlyKeys(raw, PUBLIC_FLAGS_KEYS)) return null
  if (typeof raw.maintenance !== "boolean" || typeof raw.giphy !== "boolean") {
    return null
  }
  return {
    maintenance: raw.maintenance,
    giphy: raw.giphy,
  }
}

export function parseUnreadCount(raw: unknown): UnreadCount | null {
  if (!isPlainRecord(raw)) return null
  if (
    typeof raw.count !== "number" ||
    !Number.isSafeInteger(raw.count) ||
    raw.count < 0
  ) {
    return null
  }
  return { count: raw.count }
}

export function parseAnnouncement(raw: unknown): Announcement | null {
  if (!isPlainRecord(raw)) return null
  if (!isRfc9562Uuid(raw.id)) return null
  if (typeof raw.title !== "string") return null
  if (raw.body !== null && typeof raw.body !== "string") return null
  if (raw.level !== "info" && raw.level !== "warning") return null
  if (!isIsoDatetimeWithOffset(raw.startsAt)) return null
  if (raw.endsAt !== null && !isIsoDatetimeWithOffset(raw.endsAt)) return null

  return {
    id: raw.id,
    title: raw.title,
    body: raw.body,
    level: raw.level,
    startsAt: raw.startsAt,
    endsAt: raw.endsAt,
  }
}

export function parseAnnouncementList(raw: unknown): Announcement[] | null {
  if (!Array.isArray(raw)) return null
  const result: Announcement[] = []
  for (const item of raw) {
    const parsed = parseAnnouncement(item)
    if (!parsed) return null
    result.push(parsed)
  }
  return result
}

export interface StoredAnnouncementsCache {
  fetchedAt: number
  items: Announcement[]
}

export function parseStoredAnnouncementsCache(
  raw: unknown
): StoredAnnouncementsCache | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.fetchedAt !== "number" || !Number.isFinite(raw.fetchedAt)) {
    return null
  }
  const items = parseAnnouncementList(raw.items)
  if (!items) return null
  return {
    fetchedAt: raw.fetchedAt,
    items,
  }
}
