"use client"

import "@/components/i18n/register-admin"

import { formatNumber, t } from "@/components/i18n/t"
import {
  AdminApiError,
  formatAdminProblem,
  parseAdminProblem,
} from "@/features/admin/shared/admin-api"
import { adminStatsSchema, type AdminStats } from "@/lib/contracts/admin"
import { adminStatsQuerySchema } from "@/lib/schemas/admin"

export type StatsRangeDays = 7 | 30 | 90

export type StatsMetricKey =
  | "novels"
  | "chapters"
  | "translations"
  | "aiCalls"
  | "aiChars"

export interface AdminStatsDayView {
  date: string
  novels: number | null
  chapters: number | null
  translations: number | null
  aiCalls: number | null
  aiChars: number | null
}

export interface AdminStatsViewData {
  range: AdminStats["range"]
  days: AdminStatsDayView[]
  queue: {
    pending: number | null
    manual: number | null
  }
  db: {
    sizeBytes: number | null
    limitBytes: number | null
  }
}

export const ADMIN_STATS_QUERY_KEY = (from: string, to: string) =>
  ["admin", "stats", from, to] as const

const VN_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

function formatUtcIsoDate(ms: number): string {
  const date = new Date(ms)
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/**
 * Computes inclusive [from, to] ISO calendar dates in Asia/Ho_Chi_Minh timezone:
 * to = today (VN), from = to - (days - 1) days.
 */
export function getVietnamDateRange(
  days: StatsRangeDays,
  now: Date = new Date()
): { from: string; to: string } {
  const parts = VN_DATE_PARTS_FORMATTER.formatToParts(now)
  const year = Number(parts.find((p) => p.type === "year")?.value ?? "2026")
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1")
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "1")

  const toMs = Date.UTC(year, month - 1, day)
  const fromMs = toMs - (days - 1) * 86_400_000
  return {
    from: formatUtcIsoDate(fromMs),
    to: formatUtcIsoDate(toMs),
  }
}

export function formatIsoDateVn(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function formatIsoDateShort(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  return `${match[3]}/${match[2]}`
}

export function formatStatNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return t("admin.stats.nullValue")
  }
  return formatNumber(value)
}

export function formatStatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) {
    return t("admin.stats.nullValue")
  }
  if (bytes < 1024) {
    return `${formatNumber(bytes)} B`
  }
  const kb = bytes / 1024
  if (kb < 1024) {
    return `${formatNumber(kb, { maximumFractionDigits: 1 })} KB`
  }
  const mb = kb / 1024
  if (mb < 1024) {
    return `${formatNumber(mb, { maximumFractionDigits: 1 })} MB`
  }
  const gb = mb / 1024
  return `${formatNumber(gb, { maximumFractionDigits: 2 })} GB`
}

function toNullableNonnegativeNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value
  }
  return null
}

function parseNullableStatsFallback(raw: unknown): AdminStatsViewData | null {
  if (!raw || typeof raw !== "object") return null
  const record = raw as Record<string, unknown>
  const range = record.range as Record<string, unknown> | undefined
  const queue = record.queue as Record<string, unknown> | undefined
  const db = record.db as Record<string, unknown> | undefined

  if (
    !range ||
    typeof range.from !== "string" ||
    typeof range.to !== "string" ||
    !Array.isArray(record.days) ||
    !queue ||
    !db
  ) {
    return null
  }

  const days: AdminStatsDayView[] = []
  for (const item of record.days) {
    if (!item || typeof item !== "object") return null
    const row = item as Record<string, unknown>
    if (typeof row.date !== "string") return null
    days.push({
      date: row.date,
      novels: toNullableNonnegativeNumber(row.novels),
      chapters: toNullableNonnegativeNumber(row.chapters),
      translations: toNullableNonnegativeNumber(row.translations),
      aiCalls: toNullableNonnegativeNumber(row.aiCalls),
      aiChars: toNullableNonnegativeNumber(row.aiChars),
    })
  }

  return {
    range: { from: range.from, to: range.to },
    days,
    queue: {
      pending: toNullableNonnegativeNumber(queue.pending),
      manual: toNullableNonnegativeNumber(queue.manual),
    },
    db: {
      sizeBytes: toNullableNonnegativeNumber(db.sizeBytes),
      limitBytes: toNullableNonnegativeNumber(db.limitBytes),
    },
  }
}

export async function fetchAdminStats(params: {
  from: string
  to: string
  signal?: AbortSignal
}): Promise<AdminStatsViewData> {
  const query = adminStatsQuerySchema.parse({
    from: params.from,
    to: params.to,
  })
  const search = new URLSearchParams({
    from: query.from,
    to: query.to,
  })

  let response: Response
  try {
    response = await fetch(`/api/v1/admin/stats?${search.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      signal: params.signal,
    })
  } catch {
    throw new AdminApiError(
      { status: 0, code: "NETWORK" },
      t("admin.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseAdminProblem(response, t("admin.errors.loadStats"))
    const message = formatAdminProblem(problem, t("admin.errors.loadStats"))
    throw new AdminApiError(problem, message)
  }

  const raw: unknown = await response.json()
  const strict = adminStatsSchema.safeParse(raw)
  if (strict.success) {
    return strict.data
  }

  const nullableParsed = parseNullableStatsFallback(raw)
  if (nullableParsed) {
    return nullableParsed
  }

  throw strict.error
}
