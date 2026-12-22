"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowRightIcon,
  DatabaseIcon,
  InboxIcon,
  RefreshCwIcon,
} from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { ProgressBar } from "@/components/common/progress-bar"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  AdminApiError,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminAlertsSection } from "@/features/admin/alerts/admin-alerts-section"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import {
  ADMIN_STATS_QUERY_KEY,
  fetchAdminStats,
  formatIsoDateVn,
  formatStatBytes,
  formatStatNumber,
  getVietnamDateRange,
  type AdminStatsDayView,
  type StatsMetricKey,
  type StatsRangeDays,
} from "@/features/admin/stats/admin-stats-api"
import { StatsBarChart } from "@/features/admin/stats/stats-bar-chart"
import { StatsSkeleton } from "@/features/admin/stats/stats-skeleton"

const RANGE_OPTIONS: readonly { days: StatsRangeDays; labelKey: string }[] = [
  { days: 7, labelKey: "admin.stats.ranges.7d" },
  { days: 30, labelKey: "admin.stats.ranges.30d" },
  { days: 90, labelKey: "admin.stats.ranges.90d" },
]

const SUMMARY_METRICS: readonly { key: StatsMetricKey; labelKey: string }[] = [
  { key: "novels", labelKey: "admin.stats.cards.novels" },
  { key: "chapters", labelKey: "admin.stats.cards.chapters" },
  { key: "translations", labelKey: "admin.stats.cards.translations" },
  { key: "aiCalls", labelKey: "admin.stats.cards.aiCalls" },
  { key: "aiChars", labelKey: "admin.stats.cards.aiChars" },
]

function sumMetric(
  days: AdminStatsDayView[],
  key: StatsMetricKey
): number | null {
  if (days.length === 0) return 0
  let total = 0
  let hasNumeric = false
  for (const day of days) {
    const val = day[key]
    if (typeof val === "number" && Number.isFinite(val)) {
      total += val
      hasNumeric = true
    }
  }
  return hasNumeric ? total : null
}

export function AdminStatsView() {
  const [rangeDays, setRangeDays] = React.useState<StatsRangeDays>(30)
  const [activeMetric, setActiveMetric] =
    React.useState<StatsMetricKey>("aiChars")

  const { from, to } = React.useMemo(
    () => getVietnamDateRange(rangeDays),
    [rangeDays]
  )

  const statsQuery = useQuery({
    queryKey: ADMIN_STATS_QUERY_KEY(from, to),
    queryFn: ({ signal }) => fetchAdminStats({ from, to, signal }),
    retry: shouldRetryAdminQuery,
  })

  if (
    statsQuery.error instanceof AdminApiError &&
    statsQuery.error.isMfaRequired
  ) {
    return <AdminMfaState nextPath="/admin/thong-ke" />
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("admin.stats.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("admin.stats.description")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("admin.stats.rangeGroupAria")}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
          >
            {RANGE_OPTIONS.map((option) => {
              const selected = rangeDays === option.days
              return (
                <Button
                  key={option.days}
                  type="button"
                  variant={selected ? "primary" : "ghost"}
                  size="sm"
                  aria-pressed={selected}
                  onClick={() => setRangeDays(option.days)}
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
            loading={statsQuery.isFetching && !statsQuery.isLoading}
            onClick={() => void statsQuery.refetch()}
            className="min-h-9"
          >
            <RefreshCwIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.stats.refresh")}</span>
          </Button>
        </div>
      </div>

      <AdminAlertsSection />

      {statsQuery.isLoading ? (
        <StatsSkeleton />
      ) : statsQuery.error ? (
        (() => {
          const problem =
            statsQuery.error instanceof AdminApiError
              ? statsQuery.error.problem
              : undefined
          return (
            <ErrorState
              code={problem?.code ?? "INTERNAL"}
              message={
                statsQuery.error instanceof Error
                  ? statsQuery.error.message
                  : t("admin.errors.loadStats")
              }
              requestId={problem?.requestId}
              retryAfter={problem?.retryAfter}
              onRetry={() => void statsQuery.refetch()}
            />
          )
        })()
      ) : statsQuery.data ? (
        (() => {
          const stats = statsQuery.data
          const dbUsed = stats.db.sizeBytes
          const dbLimit = stats.db.limitBytes
          const dbRatio =
            typeof dbUsed === "number" &&
            typeof dbLimit === "number" &&
            dbLimit > 0
              ? dbUsed / dbLimit
              : null

          return (
            <div className="space-y-6">
              <p
                aria-live="polite"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("admin.stats.rangeCaption", {
                  from: formatIsoDateVn(stats.range.from),
                  to: formatIsoDateVn(stats.range.to),
                })}
              </p>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {SUMMARY_METRICS.map((item) => {
                  const total = sumMetric(stats.days, item.key)
                  const isActive = activeMetric === item.key
                  return (
                    <Card
                      key={item.key}
                      size="sm"
                      data-testid={`stats-card-${item.key}`}
                      className={
                        isActive ? "ring-primary/50 bg-primary/[0.03]" : undefined
                      }
                    >
                      <CardHeader>
                        <CardDescription>{t(item.labelKey)}</CardDescription>
                        <CardTitle className="text-2xl font-bold tabular-nums">
                          {formatStatNumber(total)}
                        </CardTitle>
                      </CardHeader>
                    </Card>
                  )
                })}
              </div>

              <StatsBarChart
                days={stats.days}
                range={stats.range}
                metric={activeMetric}
                onMetricChange={setActiveMetric}
              />

              <div className="grid gap-4 md:grid-cols-2">
                <Card data-testid="stats-queue-card">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <InboxIcon
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                      <CardTitle>{t("admin.stats.queue.title")}</CardTitle>
                    </div>
                    <CardDescription>
                      {t("admin.stats.queue.description")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div
                        data-testid="stats-queue-pending"
                        className="rounded-lg border border-border bg-muted/30 p-3.5"
                      >
                        <p className="text-xs font-medium text-muted-foreground">
                          {t("admin.stats.queue.pendingLabel")}
                        </p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                          {formatStatNumber(stats.queue.pending)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("admin.stats.queue.pendingHint")}
                        </p>
                      </div>

                      <div
                        data-testid="stats-queue-manual"
                        className="rounded-lg border border-border bg-muted/30 p-3.5"
                      >
                        <p className="text-xs font-medium text-muted-foreground">
                          {t("admin.stats.queue.manualLabel")}
                        </p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                          {formatStatNumber(stats.queue.manual)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("admin.stats.queue.manualHint")}
                        </p>
                      </div>
                    </div>

                    <Button asChild variant="outline" size="sm" className="min-h-9">
                      <Link href="/mod">
                        <span>{t("admin.stats.queue.openMod")}</span>
                        <ArrowRightIcon aria-hidden="true" className="size-4" />
                      </Link>
                    </Button>
                  </CardContent>
                </Card>

                <Card data-testid="stats-db-card">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <DatabaseIcon
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                      <CardTitle>{t("admin.stats.db.title")}</CardTitle>
                    </div>
                    <CardDescription>
                      {t("admin.stats.db.description")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("admin.stats.db.usageLabel")}
                      </p>
                      <p
                        data-testid="stats-db-usage"
                        className="text-xl font-bold tabular-nums text-foreground"
                      >
                        {t("admin.stats.db.usageValue", {
                          used: formatStatBytes(dbUsed),
                          limit: formatStatBytes(dbLimit),
                        })}
                      </p>
                    </div>

                    {dbRatio !== null && dbUsed !== null && dbLimit !== null ? (
                      <ProgressBar
                        value={dbUsed}
                        max={dbLimit}
                        label={t("admin.stats.db.progressLabel")}
                      />
                    ) : null}

                    {dbRatio !== null && dbRatio >= 0.8 ? (
                      <InlineAlert
                        variant="warning"
                        description={t("admin.stats.db.warningHigh")}
                      />
                    ) : null}
                  </CardContent>
                </Card>
              </div>
            </div>
          )
        })()
      ) : null}
    </section>
  )
}
