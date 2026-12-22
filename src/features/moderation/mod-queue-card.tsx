"use client"

import "@/components/i18n/register-mod"

import {
  AlertTriangleIcon,
  BotIcon,
  CheckIcon,
  FlagIcon,
  RefreshCwIcon,
  ScaleIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"

import { InlineAlert } from "@/components/common/inline-alert"
import { ProgressBar } from "@/components/common/progress-bar"
import { StatusBadge } from "@/components/common/status-badge"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  formatModDateTime,
  getAutoDecisionLabel,
  getQueueSourceLabel,
} from "@/features/moderation/mod-format"
import { ModTargetPreviewCard } from "@/features/moderation/mod-target-preview"
import type { QueueItem } from "@/lib/contracts/moderation"

export interface ModQueueCardProps {
  item: QueueItem
  conflictMessage?: string
  isBusy?: boolean
  onApprove: (item: QueueItem) => void
  onReject: (item: QueueItem) => void
  onReloadConflict: (itemId: string) => void
}

export function ModQueueCard({
  item,
  conflictMessage,
  isBusy = false,
  onApprove,
  onReject,
  onReloadConflict,
}: ModQueueCardProps) {
  const isHighPriority = item.priority >= 5 || item.source === "appeal"
  const canDecide = item.status === "pending" && item.contentHash !== null
  const severityPercent =
    item.autoResult?.severity !== null &&
    item.autoResult?.severity !== undefined
      ? Math.round(item.autoResult.severity * 100)
      : null

  return (
    <article data-testid={`mod-queue-item-${item.id}`}>
      <Card
        className={cn(
          "overflow-hidden",
          isHighPriority && "border-warning-border/80"
        )}
      >
      <CardHeader className="space-y-2 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={item.status} />

            <Badge
              variant="outline"
              className={cn(
                "h-6 gap-1 px-2.5 text-xs font-medium",
                item.source === "appeal" &&
                  "border-warning-border bg-warning-bg text-warning-text"
              )}
            >
              {item.source === "appeal" ? (
                <ScaleIcon aria-hidden="true" className="size-3.5" />
              ) : null}
              <span>{getQueueSourceLabel(item.source)}</span>
            </Badge>

            <Badge
              variant={isHighPriority ? "outline" : "secondary"}
              className={cn(
                "h-6 px-2.5 text-xs font-medium tabular-nums",
                isHighPriority &&
                  "border-destructive-border bg-destructive-bg text-destructive-text"
              )}
            >
              {isHighPriority
                ? t("mod.queue.highPriorityBadge", {
                    priority: formatNumber(item.priority),
                  })
                : t("mod.queue.priorityLabel", {
                    priority: formatNumber(item.priority),
                  })}
            </Badge>

            {item.reportCount > 0 || item.reportWeight > 0 ? (
              <Badge
                variant="outline"
                className="h-6 gap-1 border-warning-border bg-warning-bg/70 px-2.5 text-xs font-medium text-warning-text tabular-nums"
              >
                <FlagIcon aria-hidden="true" className="size-3.5" />
                <span>
                  {t("mod.queue.reportsSummary", {
                    count: formatNumber(item.reportCount),
                    weight: formatNumber(item.reportWeight),
                  })}
                </span>
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <time dateTime={item.createdAt}>
              {t("mod.queue.createdAt", {
                time: formatModDateTime(item.createdAt),
              })}
            </time>
            {item.decidedAt ? (
              <time dateTime={item.decidedAt}>
                {t("mod.queue.decidedAt", {
                  time: formatModDateTime(item.decidedAt),
                })}
              </time>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {conflictMessage ? (
          <InlineAlert
            variant="warning"
            description={conflictMessage}
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onReloadConflict(item.id)}
              >
                <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("mod.queue.reloadItemButton")}</span>
              </Button>
            }
          />
        ) : null}

        {item.appealMessage ? (
          <div className="space-y-1.5 rounded-lg border border-warning-border bg-warning-bg/60 p-3 text-warning-text">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <ScaleIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{t("mod.queue.appealTitle")}</span>
            </p>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
              {item.appealMessage}
            </p>
          </div>
        ) : null}

        <ModTargetPreviewCard target={item.target} />

        {item.autoDecision || item.autoResult ? (
          <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <BotIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>{t("mod.queue.aiSectionTitle")}</span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {item.autoDecision ? (
                  <Badge variant="outline" className="h-6 px-2 text-xs">
                    {getAutoDecisionLabel(item.autoDecision)}
                  </Badge>
                ) : null}
                {item.autoResult?.category ? (
                  <Badge variant="secondary" className="h-6 px-2 text-xs">
                    {t("mod.queue.aiCategoryLabel", {
                      category: item.autoResult.category,
                    })}
                  </Badge>
                ) : null}
              </div>
            </div>

            {severityPercent !== null ? (
              <ProgressBar
                value={severityPercent}
                max={100}
                label={t("mod.queue.aiSeverityLabel")}
              />
            ) : null}

            {item.autoResult?.reason ? (
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("mod.queue.aiReasonLabel")}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                  {item.autoResult.reason}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {item.decisionReason ? (
          <p className="whitespace-pre-wrap break-words rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            {t("mod.queue.decisionReasonLabel", { reason: item.decisionReason })}
          </p>
        ) : null}

        {item.status === "pending" ? (
          <div className="flex flex-col gap-2 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
            {!item.contentHash ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <AlertTriangleIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t("mod.queue.noContentHashNote")}</span>
              </p>
            ) : (
              <span className="text-xs text-muted-foreground" />
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={!canDecide || isBusy}
                onClick={() => onReject(item)}
              >
                <XIcon aria-hidden="true" className="size-4" />
                <span>{t("mod.queue.rejectButton")}</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!canDecide || isBusy}
                onClick={() => onApprove(item)}
              >
                <CheckIcon aria-hidden="true" className="size-4" />
                <span>{t("mod.queue.approveButton")}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
      </Card>
    </article>
  )
}
