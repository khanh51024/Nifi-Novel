"use client"

import "@/components/i18n/register-admin"
import "@/components/i18n/register-mod"

import { formatNumber, t } from "@/components/i18n/t"
import {
  AdminApiError,
  formatAdminProblem,
  parseAdminProblem,
} from "@/features/admin/shared/admin-api"
import {
  formatIsoDateVn,
  formatStatBytes,
} from "@/features/admin/stats/admin-stats-api"
import {
  acknowledgeOpsAlertInputSchema,
  opsAlertSchema,
  opsAlertsQuerySchema,
  opsAlertsSchema,
  type OpsAlert,
  type OpsAlertsQuery,
} from "@/lib/contracts/admin"

export type OpsAlertFilterStatus = OpsAlertsQuery["status"]

export const ADMIN_ALERTS_QUERY_PREFIX = ["admin", "alerts"] as const
export const ADMIN_ALERTS_QUERY_KEY = (status: OpsAlertFilterStatus) =>
  ["admin", "alerts", status] as const

/**
 * Every GET /api/v1/admin/alerts writes a LIST_OPS_ALERTS audit entry,
 * so cache aggressively (5 minutes) and avoid background refetches.
 */
export const ADMIN_ALERTS_STALE_TIME_MS = 5 * 60 * 1000
export const ADMIN_ALERTS_MAX_ITEMS = 200

const VN_ALERT_DATETIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})

export function formatAlertDateTimeVn(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  return VN_ALERT_DATETIME_FORMATTER.format(date)
}

export function shortUuid(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id
}

function formatPercentVn(numerator: number, denominator: number): string {
  const ratio = denominator > 0 ? (numerator / denominator) * 100 : 0
  return formatNumber(ratio, { maximumFractionDigits: 1 })
}

export function getAlertKindLabel(kind: OpsAlert["kind"]): string {
  return t(`admin.alerts.kinds.${kind}`)
}

export function formatAlertSummary(alert: OpsAlert): string {
  switch (alert.kind) {
    case "db_capacity":
      return t("admin.alerts.details.dbCapacity", {
        used: formatStatBytes(alert.details.sizeBytes),
        limit: formatStatBytes(alert.details.limitBytes),
        percent: formatPercentVn(
          alert.details.sizeBytes,
          alert.details.limitBytes
        ),
      })
    case "daily_translation_budget":
      return t("admin.alerts.details.dailyBudget", {
        date: formatIsoDateVn(alert.details.date),
        used: formatNumber(alert.details.usedChars),
        limit: formatNumber(alert.details.limitChars),
        percent: formatPercentVn(
          alert.details.usedChars,
          alert.details.limitChars
        ),
      })
    case "manual_queue_backlog":
      return t("admin.alerts.details.manualBacklog", {
        pending: formatNumber(alert.details.pendingCount),
        limit: formatNumber(alert.details.limit),
      })
    case "moderation_queue_overdue":
      return t("admin.alerts.details.queueOverdue", {
        count: formatNumber(alert.details.overdueCount),
        oldest: formatAlertDateTimeVn(alert.details.oldestPendingAt),
      })
    case "role_changed":
      return t("admin.alerts.details.roleChanged", {
        action: t(`admin.alerts.details.roleActions.${alert.details.action}`),
        role: t(`mod.roles.${alert.details.role}`),
        userShort: shortUuid(alert.details.userId),
        actorShort: alert.details.actorId
          ? shortUuid(alert.details.actorId)
          : t("admin.alerts.details.systemActor"),
        time: formatAlertDateTimeVn(alert.details.changedAt),
      })
  }
}

export async function fetchAdminAlerts(
  status: OpsAlertFilterStatus,
  signal?: AbortSignal
): Promise<OpsAlert[]> {
  const query = opsAlertsQuerySchema.parse({ status })
  const search = new URLSearchParams({ status: query.status })

  let response: Response
  try {
    response = await fetch(`/api/v1/admin/alerts?${search.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      signal,
    })
  } catch {
    throw new AdminApiError(
      { status: 0, code: "NETWORK" },
      t("admin.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseAdminProblem(
      response,
      t("admin.errors.loadAlerts")
    )
    const message = formatAdminProblem(problem, t("admin.errors.loadAlerts"))
    throw new AdminApiError(problem, message)
  }

  const raw: unknown = await response.json()
  return opsAlertsSchema.parse(raw).items
}

export async function acknowledgeAdminAlert(id: string): Promise<OpsAlert> {
  const payload = acknowledgeOpsAlertInputSchema.parse({ acknowledged: true })

  let response: Response
  try {
    response = await fetch(
      `/api/v1/admin/alerts/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    )
  } catch {
    throw new AdminApiError(
      { status: 0, code: "NETWORK" },
      t("admin.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseAdminProblem(
      response,
      t("admin.errors.acknowledgeAlert")
    )
    const message = formatAdminProblem(
      problem,
      t("admin.errors.acknowledgeAlert")
    )
    throw new AdminApiError(problem, message)
  }

  const raw: unknown = await response.json()
  return opsAlertSchema.parse(raw)
}
