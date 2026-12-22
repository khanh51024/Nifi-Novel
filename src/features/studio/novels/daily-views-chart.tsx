"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"

import { ErrorState } from "@/components/common/error-state"
import { LoadingState } from "@/components/common/loading-state"
import { formatNumber, t } from "@/components/i18n/t"
import { Skeleton } from "@/components/ui/skeleton"

import {
  formatStudioFullDate,
  formatStudioShortDate,
  getLast30DaysRangeHoChiMinh,
  getStudioNovelStats,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
} from "./studio-novels-api"

export interface DailyViewsChartProps {
  novelId: string
  novelTitle: string
}

const CHART_WIDTH = 600
const CHART_HEIGHT = 128
const PLOT_TOP = 10
const PLOT_BOTTOM = 114
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP

export function DailyViewsChart({ novelId, novelTitle }: DailyViewsChartProps) {
  const range = React.useMemo(() => getLast30DaysRangeHoChiMinh(), [])

  const statsQuery = useQuery({
    queryKey: studioNovelsQueryKeys.stats(novelId, range.from, range.to),
    queryFn: () => getStudioNovelStats(novelId, range.from, range.to),
    retry: (failureCount, error) =>
      !(
        error instanceof StudioNovelsApiError &&
        error.status >= 400 &&
        error.status < 500
      ) && failureCount < 2,
  })

  if (statsQuery.isPending) {
    return (
      <div className="rounded-lg border border-border bg-muted/30 p-3">
        <LoadingState
          isLoading
          label={t("studio.novels.stats.loading")}
          skeleton={<Skeleton className="h-32 w-full rounded-md" />}
        />
      </div>
    )
  }

  if (statsQuery.isError) {
    const err = statsQuery.error
    return (
      <ErrorState
        code={err instanceof StudioNovelsApiError ? err.problem.code : "INTERNAL"}
        title={t("studio.novels.stats.errorTitle")}
        message={err instanceof StudioNovelsApiError ? err.message : undefined}
        requestId={
          err instanceof StudioNovelsApiError ? err.problem.requestId : undefined
        }
        onRetry={() => {
          void statsQuery.refetch()
        }}
        className="py-5"
      />
    )
  }

  const stats = statsQuery.data
  const days = stats.days
  const maxViews = days.reduce((max, item) => Math.max(max, item.views), 0)
  const slotWidth = days.length > 0 ? CHART_WIDTH / days.length : CHART_WIDTH
  const barWidth = Math.max(4, slotWidth - 4)

  const firstDay = days[0]?.date ?? range.from
  const midDay = days[Math.floor(days.length / 2)]?.date
  const lastDay = days[days.length - 1]?.date ?? range.to

  return (
    <div
      className="space-y-2.5 rounded-lg border border-border bg-muted/25 p-3.5"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground">
          {t("studio.novels.stats.heading")}
        </h4>
        <p className="text-xs font-medium tabular-nums text-muted-foreground">
          {t("studio.novels.stats.totalLabel", {
            total: formatNumber(stats.total),
          })}
        </p>
      </div>

      {days.length === 0 || maxViews === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {t("studio.novels.stats.empty")}
        </p>
      ) : (
        <div className="space-y-1.5">
          <svg
            role="img"
            aria-label={t("studio.novels.stats.chartAriaLabel", {
              title: novelTitle,
              total: formatNumber(stats.total),
            })}
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            className="h-32 w-full overflow-visible"
            preserveAspectRatio="none"
          >
            <line
              x1={0}
              y1={PLOT_BOTTOM}
              x2={CHART_WIDTH}
              y2={PLOT_BOTTOM}
              stroke="currentColor"
              strokeOpacity={0.2}
              strokeWidth={1}
            />
            {days.map((day, index) => {
              const height =
                day.views > 0
                  ? Math.max(3, Math.round((day.views / maxViews) * PLOT_HEIGHT))
                  : 1
              const x = index * slotWidth + (slotWidth - barWidth) / 2
              const y = PLOT_BOTTOM - height
              return (
                <rect
                  key={day.date}
                  x={x}
                  y={y}
                  width={barWidth}
                  height={height}
                  rx={2}
                  className={
                    day.views > 0 ? "fill-primary" : "fill-muted-foreground/25"
                  }
                >
                  <title>
                    {`${formatStudioFullDate(day.date)}: ${formatNumber(day.views)}`}
                  </title>
                </rect>
              )
            })}
          </svg>

          <div
            className="flex items-center justify-between text-xs tabular-nums text-muted-foreground"
            aria-hidden="true"
          >
            <span>{formatStudioShortDate(firstDay)}</span>
            {midDay ? <span>{formatStudioShortDate(midDay)}</span> : null}
            <span>{formatStudioShortDate(lastDay)}</span>
          </div>
        </div>
      )}

      {/* Bảng số liệu cho trình đọc màn hình theo yêu cầu a11y */}
      <table className="sr-only">
        <caption>
          {t("studio.novels.stats.tableCaption", { title: novelTitle })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("studio.novels.stats.colDate")}</th>
            <th scope="col">{t("studio.novels.stats.colViews")}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.date}>
              <td>{formatStudioFullDate(day.date)}</td>
              <td>{formatNumber(day.views)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
