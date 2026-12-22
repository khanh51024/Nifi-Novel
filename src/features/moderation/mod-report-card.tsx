"use client"

import "@/components/i18n/register-mod"

import Link from "next/link"
import {
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  FlagIcon,
  ShieldCheckIcon,
  UserIcon,
  XCircleIcon,
} from "lucide-react"
import { cn } from "cn"

import { formatNumber, t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  formatModDateTime,
  getInitials,
  getReportReasonLabel,
  getReportStatusLabel,
} from "@/features/moderation/mod-format"
import { ModTargetPreviewCard } from "@/features/moderation/mod-target-preview"
import type { ModReport } from "@/lib/contracts/moderation"

export interface ModReportCardProps {
  report: ModReport
  isBusy?: boolean
  onDismiss: (report: ModReport) => void
  onUphold: (report: ModReport) => void
  onToggleCommentVisibility: (report: ModReport, visible: boolean) => void
}

const REPORT_STATUS_STYLE: Record<ModReport["status"], string> = {
  open: "border-warning-border bg-warning-bg text-warning-text",
  resolved: "border-destructive-border bg-destructive-bg text-destructive-text",
  dismissed: "border-border bg-muted text-muted-foreground",
}

export function ModReportCard({
  report,
  isBusy = false,
  onDismiss,
  onUphold,
  onToggleCommentVisibility,
}: ModReportCardProps) {
  const canToggleComment =
    report.targetType === "comment" && !report.target.isDeleted
  const isCommentHidden =
    report.target.moderationStatus === "rejected" ||
    report.target.moderationStatus === "flagged"

  return (
    <article data-testid={`mod-report-item-${report.id}`}>
      <Card className="overflow-hidden">
        <CardHeader className="space-y-2 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant="outline"
                className={cn(
                  "h-6 px-2.5 text-xs font-medium",
                  REPORT_STATUS_STYLE[report.status]
                )}
              >
                {getReportStatusLabel(report.status)}
              </Badge>

              <Badge
                variant="secondary"
                className="h-6 gap-1 px-2.5 text-xs font-medium"
              >
                <FlagIcon aria-hidden="true" className="size-3.5" />
                <span>{getReportReasonLabel(report.reason)}</span>
              </Badge>

              <Badge
                variant="outline"
                className="h-6 px-2.5 text-xs font-medium tabular-nums"
              >
                {t("mod.reports.weightBadge", {
                  weight: formatNumber(report.weight),
                })}
              </Badge>
            </div>

            <time
              dateTime={report.createdAt}
              className="text-xs text-muted-foreground"
            >
              {t("mod.reports.createdAt", {
                time: formatModDateTime(report.createdAt),
              })}
            </time>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">
              {t("mod.reports.reporterLabel")}:
            </span>
            {report.reporter ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <Avatar className="size-5 shrink-0">
                  {report.reporter.avatarUrl ? (
                    <AvatarImage
                      src={report.reporter.avatarUrl}
                      alt={report.reporter.displayName}
                    />
                  ) : null}
                  <AvatarFallback className="text-[10px]">
                    {getInitials(report.reporter.displayName)}
                  </AvatarFallback>
                </Avatar>
                <Link
                  href={`/mod/nguoi-dung/${report.reporter.id}`}
                  className="truncate font-medium text-primary underline-offset-4 hover:underline"
                >
                  {report.reporter.displayName} (@{report.reporter.username})
                </Link>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <UserIcon aria-hidden="true" className="size-3.5" />
                <span>{t("mod.reports.unknownReporter")}</span>
              </span>
            )}
          </div>

          {report.detail ? (
            <div className="space-y-1 rounded-lg border border-border/70 bg-background p-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mod.reports.detailLabel")}
              </p>
              <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                {report.detail}
              </p>
            </div>
          ) : null}

          <ModTargetPreviewCard target={report.target} />

          {report.handledAt ? (
            <div className="space-y-1 rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <ShieldCheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>
                  {report.handledBy
                    ? t("mod.reports.handledSummary", {
                        actor: report.handledBy.displayName,
                        time: formatModDateTime(report.handledAt),
                      })
                    : t("mod.reports.handledSummaryUnknown", {
                        time: formatModDateTime(report.handledAt),
                      })}
                </span>
              </p>
              {report.resolutionNote ? (
                <p className="whitespace-pre-wrap break-words">
                  {t("mod.reports.resolutionNote", {
                    note: report.resolutionNote,
                  })}
                </p>
              ) : null}
            </div>
          ) : null}

          {report.status === "open" || canToggleComment ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
              {canToggleComment ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() =>
                    onToggleCommentVisibility(report, isCommentHidden)
                  }
                >
                  {isCommentHidden ? (
                    <>
                      <EyeIcon aria-hidden="true" className="size-4" />
                      <span>{t("mod.reports.showCommentButton")}</span>
                    </>
                  ) : (
                    <>
                      <EyeOffIcon aria-hidden="true" className="size-4" />
                      <span>{t("mod.reports.hideCommentButton")}</span>
                    </>
                  )}
                </Button>
              ) : null}

              {report.status === "open" ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onDismiss(report)}
                  >
                    <XCircleIcon aria-hidden="true" className="size-4" />
                    <span>{t("mod.reports.dismissButton")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onUphold(report)}
                  >
                    <CheckCircle2Icon aria-hidden="true" className="size-4" />
                    <span>{t("mod.reports.upholdButton")}</span>
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </article>
  )
}
