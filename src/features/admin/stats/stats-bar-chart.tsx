"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { cn } from "cn"
import { BarChart3Icon, TableIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  formatIsoDateShort,
  formatIsoDateVn,
  formatStatNumber,
  type AdminStatsDayView,
  type StatsMetricKey,
} from "@/features/admin/stats/admin-stats-api"

const METRICS: readonly { key: StatsMetricKey; labelKey: string }[] = [
  { key: "novels", labelKey: "admin.stats.cards.novels" },
  { key: "chapters", labelKey: "admin.stats.cards.chapters" },
  { key: "translations", labelKey: "admin.stats.cards.translations" },
  { key: "aiCalls", labelKey: "admin.stats.cards.aiCalls" },
  { key: "aiChars", labelKey: "admin.stats.cards.aiChars" },
]

const SVG_WIDTH = 640
const SVG_HEIGHT = 240
const PAD_LEFT = 56
const PAD_RIGHT = 16
const PAD_TOP = 16
const PAD_BOTTOM = 34
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM

function formatAxisTick(value: number): string {
  if (value >= 1_000_000) {
    return `${formatNumber(value / 1_000_000, { maximumFractionDigits: 1 })}M`
  }
  if (value >= 1_000) {
    return `${formatNumber(value / 1_000, { maximumFractionDigits: 1 })}k`
  }
  return formatNumber(Math.round(value))
}

export interface StatsBarChartProps {
  days: AdminStatsDayView[]
  range: { from: string; to: string }
  metric: StatsMetricKey
  onMetricChange: (metric: StatsMetricKey) => void
}

export function StatsBarChart({
  days,
  range,
  metric,
  onMetricChange,
}: StatsBarChartProps) {
  const [showTable, setShowTable] = React.useState(false)
  const tableId = React.useId()

  const activeMetricSpec =
    METRICS.find((item) => item.key === metric) ?? METRICS[0]
  const activeMetricLabel = t(activeMetricSpec.labelKey)

  const values = days.map((day) => day[metric])
  const numericValues = values.filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value)
  )
  const totalValue =
    days.length === 0
      ? 0
      : numericValues.length === 0
        ? null
        : numericValues.reduce((sum, item) => sum + item, 0)
  const peakValue =
    numericValues.length === 0 ? null : Math.max(...numericValues)
  const chartMax = Math.max(peakValue ?? 0, 1)

  const slotWidth = days.length > 0 ? PLOT_WIDTH / days.length : PLOT_WIDTH
  const barWidth = Math.max(2, Math.min(28, slotWidth * 0.68))

  const tickStep =
    days.length <= 10 ? 1 : days.length <= 35 ? 5 : Math.ceil(days.length / 8)

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>{t("admin.stats.chart.title")}</CardTitle>
            <CardDescription>
              {t("admin.stats.chart.description")}
            </CardDescription>
          </div>

          {days.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={showTable}
              aria-controls={tableId}
              onClick={() => setShowTable((prev) => !prev)}
              className="min-h-9 shrink-0"
            >
              <TableIcon aria-hidden="true" className="size-4" />
              <span>
                {showTable
                  ? t("admin.stats.chart.toggleTableHide")
                  : t("admin.stats.chart.toggleTableShow")}
              </span>
            </Button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label={t("admin.stats.chart.metricGroupAria")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {METRICS.map((item) => {
            const isSelected = item.key === metric
            return (
              <Button
                key={item.key}
                type="button"
                variant={isSelected ? "primary" : "outline"}
                size="sm"
                aria-pressed={isSelected}
                onClick={() => onMetricChange(item.key)}
                className="min-h-9"
              >
                {t(item.labelKey)}
              </Button>
            )
          })}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {days.length === 0 ? (
          <EmptyState
            icon={<BarChart3Icon className="size-5" />}
            title={t("admin.stats.chart.emptyTitle")}
            description={t("admin.stats.chart.emptyDesc")}
          />
        ) : (
          <>
            <div className="w-full rounded-lg border border-border bg-muted/20 p-2 sm:p-3">
              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                role="img"
                aria-label={t("admin.stats.chart.svgAria", {
                  metric: activeMetricLabel,
                  from: formatIsoDateVn(range.from),
                  to: formatIsoDateVn(range.to),
                  total: formatStatNumber(totalValue),
                  peak: formatStatNumber(peakValue),
                })}
                className="h-56 w-full select-none text-primary sm:h-64"
                preserveAspectRatio="xMidYMid meet"
              >
                {[0, 0.5, 1].map((ratio) => {
                  const y = PAD_TOP + PLOT_HEIGHT * (1 - ratio)
                  const tickValue = chartMax * ratio
                  return (
                    <g key={ratio}>
                      <line
                        x1={PAD_LEFT}
                        x2={SVG_WIDTH - PAD_RIGHT}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity={ratio === 0 ? 0.25 : 0.12}
                        strokeDasharray={ratio === 0 ? undefined : "4 4"}
                      />
                      <text
                        x={PAD_LEFT - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-muted-foreground text-[11px]"
                      >
                        {formatAxisTick(tickValue)}
                      </text>
                    </g>
                  )
                })}

                {days.map((day, index) => {
                  const rawValue = day[metric]
                  const numeric =
                    typeof rawValue === "number" && Number.isFinite(rawValue)
                      ? rawValue
                      : 0
                  const height =
                    rawValue === null || numeric <= 0
                      ? 0
                      : Math.max(2, (numeric / chartMax) * PLOT_HEIGHT)
                  const x =
                    PAD_LEFT + index * slotWidth + (slotWidth - barWidth) / 2
                  const y = PAD_TOP + PLOT_HEIGHT - height
                  const showTick =
                    index === 0 ||
                    index === days.length - 1 ||
                    index % tickStep === 0

                  return (
                    <g key={day.date}>
                      {height > 0 ? (
                        <rect
                          x={x}
                          y={y}
                          width={barWidth}
                          height={height}
                          rx={Math.min(3, barWidth / 2)}
                          fill="currentColor"
                          className="transition-opacity hover:opacity-80"
                        >
                          <title>
                            {t("admin.stats.chart.barTitle", {
                              date: formatIsoDateVn(day.date),
                              value: formatStatNumber(rawValue),
                            })}
                          </title>
                        </rect>
                      ) : (
                        <rect
                          x={x}
                          y={PAD_TOP + PLOT_HEIGHT - 2}
                          width={barWidth}
                          height={2}
                          fill="currentColor"
                          fillOpacity={0.18}
                        >
                          <title>
                            {t("admin.stats.chart.barTitle", {
                              date: formatIsoDateVn(day.date),
                              value: formatStatNumber(rawValue),
                            })}
                          </title>
                        </rect>
                      )}

                      {showTick ? (
                        <text
                          x={PAD_LEFT + index * slotWidth + slotWidth / 2}
                          y={SVG_HEIGHT - 10}
                          textAnchor="middle"
                          className="fill-muted-foreground text-[10px]"
                        >
                          {formatIsoDateShort(day.date)}
                        </text>
                      ) : null}
                    </g>
                  )
                })}
              </svg>
            </div>

            <div
              id={tableId}
              className={cn(
                showTable
                  ? "overflow-x-auto rounded-lg border border-border"
                  : "sr-only"
              )}
            >
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <caption className="sr-only">
                  {t("admin.stats.chart.tableCaption")}
                </caption>
                <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      {t("admin.stats.chart.dateCol")}
                    </th>
                    {METRICS.map((item) => (
                      <th
                        key={item.key}
                        scope="col"
                        className="px-3 py-2 text-right font-medium"
                      >
                        {t(item.labelKey)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {days.map((day) => (
                    <tr key={day.date} className="hover:bg-muted/30">
                      <th
                        scope="row"
                        className="px-3 py-2 font-medium whitespace-nowrap text-foreground"
                      >
                        {formatIsoDateVn(day.date)}
                      </th>
                      {METRICS.map((item) => (
                        <td
                          key={item.key}
                          className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-foreground"
                        >
                          {formatStatNumber(day[item.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
