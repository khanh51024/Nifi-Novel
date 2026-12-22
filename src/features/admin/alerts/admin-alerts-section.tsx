"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CheckIcon,
  RefreshCwIcon,
} from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { notify } from "@/components/common/notify"
import { useHydrated } from "@/components/common/use-hydrated"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ADMIN_ALERTS_MAX_ITEMS,
  ADMIN_ALERTS_QUERY_KEY,
  ADMIN_ALERTS_QUERY_PREFIX,
  ADMIN_ALERTS_STALE_TIME_MS,
  acknowledgeAdminAlert,
  fetchAdminAlerts,
  formatAlertDateTimeVn,
  formatAlertSummary,
  getAlertKindLabel,
  type OpsAlertFilterStatus,
} from "@/features/admin/alerts/admin-alerts-api"
import { AdminAlertsSkeleton } from "@/features/admin/alerts/admin-alerts-skeleton"
import {
  AdminApiError,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import type { OpsAlert } from "@/lib/contracts/admin"

const FILTER_OPTIONS: readonly {
  status: OpsAlertFilterStatus
  labelKey: string
}[] = [
  { status: "open", labelKey: "admin.alerts.filters.open" },
  { status: "all", labelKey: "admin.alerts.filters.all" },
]

function AlertItemCard({
  alert,
  isPending,
  onAcknowledge,
}: {
  alert: OpsAlert
  isPending: boolean
  onAcknowledge: (alert: OpsAlert) => void
}) {
  const kindLabel = getAlertKindLabel(alert.kind)
  const isAcknowledged = alert.acknowledgedAt !== null
  const summaryText = formatAlertSummary(alert)

  return (
    <article
      data-testid={`ops-alert-${alert.id}`}
      data-alert-kind={alert.kind}
      data-alert-status={isAcknowledged ? "acknowledged" : "open"}
      className="rounded-xl border border-border bg-background/60 p-4 transition-colors"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground break-words">
              {kindLabel}
            </h3>

            <Badge
              variant="outline"
              className="border-warning-border bg-warning-bg text-warning-text"
            >
              <AlertTriangleIcon aria-hidden="true" className="size-3" />
              <span>{t(`admin.alerts.severity.${alert.severity}`)}</span>
            </Badge>

            {isAcknowledged ? (
              <Badge
                variant="outline"
                className="border-success-border bg-success-bg text-success-text"
              >
                <CheckCircle2Icon aria-hidden="true" className="size-3" />
                <span>{t("admin.alerts.status.acknowledged")}</span>
              </Badge>
            ) : (
              <Badge variant="secondary">
                <span>{t("admin.alerts.status.open")}</span>
              </Badge>
            )}
          </div>

          <p className="text-sm text-foreground break-words">{summaryText}</p>

          {alert.kind === "role_changed" ? (
            <dl className="grid gap-1.5 rounded-lg border border-border/80 bg-muted/30 p-2.5 text-xs sm:grid-cols-3">
              <div className="min-w-0 space-y-0.5">
                <dt className="font-medium text-muted-foreground">
                  {t("admin.alerts.details.roleMetaUserId")}
                </dt>
                <dd>
                  <code
                    title={alert.details.userId}
                    className="font-mono text-foreground break-all select-all"
                  >
                    {alert.details.userId}
                  </code>
                </dd>
              </div>
              <div className="min-w-0 space-y-0.5">
                <dt className="font-medium text-muted-foreground">
                  {t("admin.alerts.details.roleMetaActorId")}
                </dt>
                <dd>
                  {alert.details.actorId ? (
                    <code
                      title={alert.details.actorId}
                      className="font-mono text-foreground break-all select-all"
                    >
                      {alert.details.actorId}
                    </code>
                  ) : (
                    <span className="text-foreground">
                      {t("admin.alerts.details.systemActor")}
                    </span>
                  )}
                </dd>
              </div>
              <div className="min-w-0 space-y-0.5">
                <dt className="font-medium text-muted-foreground">
                  {t("admin.alerts.details.roleMetaAuditId")}
                </dt>
                <dd>
                  <code className="font-mono tabular-nums text-foreground">
                    #{alert.details.auditId}
                  </code>
                </dd>
              </div>
            </dl>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              {t("admin.alerts.firstSeen", {
                time: formatAlertDateTimeVn(alert.firstSeen),
              })}
            </span>
            <span>
              {t("admin.alerts.lastSeen", {
                time: formatAlertDateTimeVn(alert.lastSeen),
              })}
            </span>
            <span>
              {t("admin.alerts.occurrenceCount", {
                count: formatNumber(alert.count),
              })}
            </span>
            {alert.acknowledgedAt ? (
              <span>
                {t("admin.alerts.acknowledgedAt", {
                  time: formatAlertDateTimeVn(alert.acknowledgedAt),
                })}
              </span>
            ) : null}
          </div>
        </div>

        {!isAcknowledged ? (
          <div className="shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={isPending}
              disabled={isPending}
              aria-label={t("admin.alerts.acknowledgeButtonAria", {
                kind: kindLabel,
              })}
              onClick={() => onAcknowledge(alert)}
              className="min-h-9 w-full sm:w-auto"
            >
              {!isPending ? (
                <CheckIcon aria-hidden="true" className="size-4" />
              ) : null}
              <span>
                {isPending
                  ? t("admin.alerts.acknowledging")
                  : t("admin.alerts.acknowledgeButton")}
              </span>
            </Button>
          </div>
        ) : null}
      </div>
    </article>
  )
}

export function AdminAlertsSection() {
  const [status, setStatus] = React.useState<OpsAlertFilterStatus>("open")
  const [pendingIds, setPendingIds] = React.useState<ReadonlySet<string>>(
    () => new Set()
  )
  const queryClient = useQueryClient()
  const isHydrated = useHydrated()

  const alertsQuery = useQuery({
    queryKey: ADMIN_ALERTS_QUERY_KEY(status),
    queryFn: ({ signal }) => fetchAdminAlerts(status, signal),
    staleTime: ADMIN_ALERTS_STALE_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: shouldRetryAdminQuery,
  })

  const acknowledgeMutation = useMutation({
    mutationFn: (alert: OpsAlert) => acknowledgeAdminAlert(alert.id),
    onMutate: (alert) => {
      setPendingIds((prev) => {
        const next = new Set(prev)
        next.add(alert.id)
        return next
      })
    },
    onSuccess: (_updated, alert) => {
      notify.success(
        t("admin.alerts.toasts.acknowledged", {
          kind: getAlertKindLabel(alert.kind),
        })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_ALERTS_QUERY_PREFIX,
      })
    },
    onError: (error) => {
      const problem =
        error instanceof AdminApiError ? error.problem : undefined
      const message =
        error instanceof Error
          ? error.message
          : t("admin.errors.acknowledgeAlert")
      notify.error(message, { requestId: problem?.requestId })
      if (error instanceof AdminApiError && error.isNotFound) {
        void queryClient.invalidateQueries({
          queryKey: ADMIN_ALERTS_QUERY_PREFIX,
        })
      }
    },
    onSettled: (_data, _error, alert) => {
      setPendingIds((prev) => {
        if (!prev.has(alert.id)) return prev
        const next = new Set(prev)
        next.delete(alert.id)
        return next
      })
    },
  })

  const handleAcknowledge = React.useCallback(
    (alert: OpsAlert) => {
      if (pendingIds.has(alert.id)) return
      acknowledgeMutation.mutate(alert)
    },
    [acknowledgeMutation, pendingIds]
  )

  // AdminNav dùng chung cache và có thể tải xong trước khi phần này hydrate:
  // lần render đầu phải giống HTML từ server (khung chờ).
  const isLoading = !isHydrated || alertsQuery.isLoading

  if (
    isHydrated &&
    alertsQuery.error instanceof AdminApiError &&
    alertsQuery.error.isMfaRequired
  ) {
    return <AdminMfaState nextPath="/admin/thong-ke" />
  }

  const items = alertsQuery.data ?? []
  const isCapped = items.length >= ADMIN_ALERTS_MAX_ITEMS

  return (
    <section
      aria-labelledby="canh-bao-van-hanh"
      data-testid="admin-alerts-section"
    >
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle>
              <h2
                id="canh-bao-van-hanh"
                className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground"
              >
                <AlertTriangleIcon
                  aria-hidden="true"
                  className="size-4 text-warning-text"
                />
                <span>{t("admin.alerts.title")}</span>
              </h2>
            </CardTitle>
            <CardDescription>{t("admin.alerts.description")}</CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t("admin.alerts.filterGroupAria")}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
            >
              {FILTER_OPTIONS.map((option) => {
                const selected = status === option.status
                return (
                  <Button
                    key={option.status}
                    type="button"
                    variant={selected ? "primary" : "ghost"}
                    size="sm"
                    aria-pressed={selected}
                    onClick={() => setStatus(option.status)}
                    className="min-h-9"
                  >
                    {t(option.labelKey)}
                  </Button>
                )
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("admin.alerts.refreshAria")}
              loading={alertsQuery.isFetching && !isLoading}
              onClick={() => void alertsQuery.refetch()}
              className="min-h-9"
            >
              <RefreshCwIcon aria-hidden="true" className="size-4" />
              <span>{t("admin.alerts.refresh")}</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {isLoading ? (
            <AdminAlertsSkeleton />
          ) : alertsQuery.error ? (
            (() => {
              const problem =
                alertsQuery.error instanceof AdminApiError
                  ? alertsQuery.error.problem
                  : undefined
              return (
                <ErrorState
                  code={problem?.code ?? "INTERNAL"}
                  message={
                    alertsQuery.error instanceof Error
                      ? alertsQuery.error.message
                      : t("admin.errors.loadAlerts")
                  }
                  requestId={problem?.requestId}
                  retryAfter={problem?.retryAfter}
                  onRetry={() => void alertsQuery.refetch()}
                />
              )
            })()
          ) : (
            <>
              <p
                aria-live="polite"
                data-testid="admin-alerts-count"
                className="text-xs font-medium text-muted-foreground tabular-nums"
              >
                {isCapped
                  ? t("admin.alerts.resultCountCapped", {
                      count: formatNumber(ADMIN_ALERTS_MAX_ITEMS),
                    })
                  : t("admin.alerts.resultCount", {
                      count: formatNumber(items.length),
                    })}
              </p>

              {items.length === 0 ? (
                <EmptyState
                  icon={
                    <CheckCircle2Icon className="size-5 text-success-text" />
                  }
                  title={
                    status === "open"
                      ? t("admin.alerts.emptyOpen.title")
                      : t("admin.alerts.emptyAll.title")
                  }
                  description={
                    status === "open"
                      ? t("admin.alerts.emptyOpen.desc")
                      : t("admin.alerts.emptyAll.desc")
                  }
                />
              ) : (
                <div className="space-y-3" data-testid="admin-alerts-list">
                  {items.map((alert) => (
                    <AlertItemCard
                      key={alert.id}
                      alert={alert}
                      isPending={pendingIds.has(alert.id)}
                      onAcknowledge={handleAcknowledge}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
