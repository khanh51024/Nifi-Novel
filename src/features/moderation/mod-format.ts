import "@/components/i18n/register-mod"

import { formatDate, t } from "@/components/i18n/t"
import type { ReportReason, TargetType } from "@/lib/contracts/community"
import type {
  AutoDecision,
  ModUserProfile,
  QueueSource,
  QueueStatus,
  ReportStatus,
} from "@/lib/contracts/moderation"

const DAY_MS = 24 * 60 * 60 * 1000
const CAP_SAFETY_MARGIN_MS = 60 * 1000
const HO_CHI_MINH_OFFSET_MS = 7 * 60 * 60 * 1000

export const MUTE_DAY_OPTIONS = [1, 3, 7, 14, 30] as const
export const MODERATOR_BAN_DAY_OPTIONS = [1, 3, 7] as const
export const ADMIN_BAN_DAY_OPTIONS = [1, 3, 7, 14, 30, 90] as const
export const MODERATOR_MUTE_CAP_DAYS = 30
export const MODERATOR_BAN_CAP_DAYS = 7

function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

export function formatIsoWithHoChiMinhOffset(timestampMs: number): string {
  const shifted = new Date(timestampMs + HO_CHI_MINH_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = pad2(shifted.getUTCMonth() + 1)
  const day = pad2(shifted.getUTCDate())
  const hours = pad2(shifted.getUTCHours())
  const minutes = pad2(shifted.getUTCMinutes())
  const seconds = pad2(shifted.getUTCSeconds())
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+07:00`
}

/**
 * Computes an ISO 8601 timestamp with +07:00 offset for moderation mute/ban actions.
 * When `days` is at the RPC cap (e.g. 7 days for moderator ban, 30 days for mute),
 * subtracts a 1-minute safety margin so slight client clock drift does not trigger 403.
 */
export function computeModerationUntilIso(
  days: number,
  options?: { capDays?: number; nowMs?: number }
): string {
  const nowMs = options?.nowMs ?? Date.now()
  const isAtCap =
    options?.capDays !== undefined && days >= options.capDays
  const targetMs =
    nowMs + days * DAY_MS - (isAtCap ? CAP_SAFETY_MARGIN_MS : 0)
  return formatIsoWithHoChiMinhOffset(targetMs)
}

export function formatModDateTime(iso: string): string {
  return formatDate(iso, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

export function formatModDate(iso: string): string {
  return formatDate(iso, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

export function isActiveRestriction(
  until: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!until) return false
  if (until === "infinity") return true
  const parsed = Date.parse(until)
  return Number.isFinite(parsed) && parsed > nowMs
}

export function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) {
    return [...parts[0]].slice(0, 2).join("").toUpperCase()
  }
  return `${[...parts[0]][0] ?? ""}${[...parts[parts.length - 1]][0] ?? ""}`.toUpperCase()
}

export function getTargetTypeLabel(type: TargetType): string {
  return t(`mod.targets.${type}`)
}

export function getQueueSourceLabel(source: QueueSource): string {
  return t(`mod.sources.${source}`)
}

export function getQueueStatusLabel(status: QueueStatus): string {
  return t(`mod.queueStatus.${status}`)
}

export function getReportStatusLabel(status: ReportStatus): string {
  return t(`mod.reportStatus.${status}`)
}

export function getReportReasonLabel(reason: ReportReason): string {
  return t(`reports.reasons.${reason}`)
}

export function getAutoDecisionLabel(decision: AutoDecision): string {
  return t(`mod.autoDecision.${decision}`)
}

export function getRoleLabel(
  role: ModUserProfile["user"]["roles"][number]
): string {
  return t(`mod.roles.${role}`)
}

export function getHistoryKindLabel(
  kind: ModUserProfile["history"][number]["kind"]
): string {
  return t(`mod.user.historyKinds.${kind}`)
}
