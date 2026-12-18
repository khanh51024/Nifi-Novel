import type { Announcement } from "@/lib/contracts/notifications"

const HO_CHI_MINH_OFFSET_MS = 7 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

/**
 * Converts an ISO timestamp (UTC or with offset) into a `YYYY-MM-DDTHH:mm`
 * string in Asia/Ho_Chi_Minh (UTC+7) for `<input type="datetime-local">`.
 */
export function isoToVietnamDatetimeLocal(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return ""
  const shifted = new Date(parsed + HO_CHI_MINH_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = pad2(shifted.getUTCMonth() + 1)
  const day = pad2(shifted.getUTCDate())
  const hours = pad2(shifted.getUTCHours())
  const minutes = pad2(shifted.getUTCMinutes())
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

/**
 * Parses a `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DDTHH:mm:ss`) value interpreted as
 * Asia/Ho_Chi_Minh (UTC+7) and returns a canonical ISO UTC string (`...Z`).
 */
export function vietnamDatetimeLocalToIsoUtc(value: string): string | null {
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    trimmed
  )
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hours = Number(match[4])
  const minutes = Number(match[5])
  const seconds = match[6] ? Number(match[6]) : 0

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hours > 23 ||
    minutes > 59 ||
    seconds > 59
  ) {
    return null
  }

  // Validate real calendar date (reject e.g. 2026-02-30).
  const check = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  const utcMs = check.getTime() - HO_CHI_MINH_OFFSET_MS
  return new Date(utcMs).toISOString()
}

/**
 * Parses a `YYYY-MM-DD` date in Asia/Ho_Chi_Minh as end-of-day (23:59:59+07:00)
 * and returns an ISO UTC string.
 */
export function vietnamDateEndOfDayToIsoUtc(dateValue: string): string | null {
  const trimmed = dateValue.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  return vietnamDatetimeLocalToIsoUtc(`${trimmed}T23:59:59`)
}

export function getDefaultVietnamDatetimeLocal(
  offsetMinutes: number = 0,
  nowMs: number = Date.now()
): string {
  return isoToVietnamDatetimeLocal(
    new Date(nowMs + offsetMinutes * MINUTE_MS).toISOString()
  )
}

export function getDefaultVietnamDate(
  offsetDays: number = 7,
  nowMs: number = Date.now()
): string {
  const shifted = new Date(nowMs + offsetDays * DAY_MS + HO_CHI_MINH_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = pad2(shifted.getUTCMonth() + 1)
  const day = pad2(shifted.getUTCDate())
  return `${year}-${month}-${day}`
}

export type AnnouncementLifecycleStatus = "active" | "upcoming" | "expired"

export function getAnnouncementStatus(
  announcement: Pick<Announcement, "startsAt" | "endsAt">,
  nowMs: number = Date.now()
): AnnouncementLifecycleStatus {
  const startsMs = Date.parse(announcement.startsAt)
  const endsMs = announcement.endsAt
    ? Date.parse(announcement.endsAt)
    : Number.POSITIVE_INFINITY

  if (Number.isFinite(startsMs) && nowMs < startsMs) {
    return "upcoming"
  }
  if (Number.isFinite(endsMs) && nowMs >= endsMs) {
    return "expired"
  }
  return "active"
}
