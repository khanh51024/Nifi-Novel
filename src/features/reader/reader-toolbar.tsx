"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  ArrowLeftIcon,
  FlagIcon,
  ListOrderedIcon,
  ShieldAlertIcon,
  SlidersHorizontalIcon,
} from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import type { SaveOfflineButtonProps } from "@/features/offline/save-offline-button"
import { BookmarkButton } from "@/features/reader/bookmark-button"
import { useChapterSession } from "@/features/reader/reader-session-store"
import { useOptionalChapterReportContext } from "@/features/reports/chapter-report-context"

const ReportDialog = dynamic(
  () =>
    import("@/features/reports/report-dialog").then((mod) => mod.ReportDialog),
  { ssr: false }
)

const SaveOfflineButton = dynamic(
  () =>
    import("@/features/offline/save-offline-button").then(
      (mod) => mod.SaveOfflineButton
    ),
  {
    ssr: false,
    loading: () => (
      <span aria-hidden="true" className="inline-block size-9 shrink-0" />
    ),
  }
)

export interface ReaderToolbarProps {
  novelSlug: string
  novelTitle: string
  chapterLabel: string
  percent: number
  barsVisible: boolean
  isActiveParagraphBookmarked: boolean
  canReportFeedback?: boolean
  offlineSaveTarget?: SaveOfflineButtonProps
  onRevealBars: () => void
  onOpenSettings: () => void
  onOpenBookmark: () => void
  onOpenFeedback?: () => void
}

export function ReaderToolbar({
  novelSlug,
  novelTitle,
  chapterLabel,
  percent,
  barsVisible,
  isActiveParagraphBookmarked,
  canReportFeedback = false,
  offlineSaveTarget,
  onRevealBars,
  onOpenSettings,
  onOpenBookmark,
  onOpenFeedback,
}: ReaderToolbarProps) {
  const pct = Math.round(percent * 100)
  const reportContext = useOptionalChapterReportContext()
  const chapterSession = useChapterSession(reportContext?.chapterId ?? "")
  const [reportOpen, setReportOpen] = React.useState(false)
  const [reportMounted, setReportMounted] = React.useState(false)
  const reportTriggerRef = React.useRef<HTMLButtonElement>(null)

  return (
    <div
      role="region"
      aria-label={t("reader.toolbarTopAria")}
      onFocusCapture={onRevealBars}
      className={`reader-surface reader-bar-transition sticky top-14 z-30 border-b backdrop-blur-sm transition-all duration-200 ${
        barsVisible
          ? "translate-y-0 opacity-100"
          : "-translate-y-full opacity-0 pointer-events-none"
      }`}
    >
      <div className="mx-auto flex h-13 max-w-5xl items-center justify-between gap-2 px-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="min-h-9 min-w-9 shrink-0 text-current hover:bg-current/10"
          >
            <Link
              href={`/truyen/${novelSlug}`}
              aria-label={t("reader.backToNovel")}
            >
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
            </Link>
          </Button>

          <div className="w-0 min-w-0 flex-1 overflow-hidden">
            <p className="text-xs font-medium text-[var(--reader-muted-fg)]">
              <Link
                href={`/truyen/${novelSlug}`}
                className="block truncate leading-6 hover:underline underline-offset-2"
              >
                {novelTitle}
              </Link>
            </p>
            <p className="truncate text-sm font-semibold leading-5">
              {chapterLabel}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="min-h-9 min-w-9 text-current hover:bg-current/10"
          >
            <Link
              href={`/truyen/${novelSlug}#novel-toc-heading`}
              aria-label={t("reader.tocButton")}
            >
              <ListOrderedIcon aria-hidden="true" className="size-4" />
            </Link>
          </Button>

          {canReportFeedback && onOpenFeedback ? (
            <IconButton
              icon={<FlagIcon className="size-4" />}
              label={t("reader.feedback.triggerButton")}
              size="icon"
              variant="ghost"
              tooltipSide="bottom"
              className="min-h-9 min-w-9 text-current hover:bg-current/10"
              onClick={onOpenFeedback}
            />
          ) : null}

          {reportContext ? (
            <IconButton
              ref={reportTriggerRef}
              icon={<ShieldAlertIcon className="size-4" />}
              label={t("reports.reportChapterButton")}
              size="icon"
              variant="ghost"
              tooltipSide="bottom"
              className="min-h-9 min-w-9 text-current hover:bg-current/10"
              onClick={() => {
                onRevealBars()
                React.startTransition(() => {
                  setReportMounted(true)
                  setReportOpen(true)
                })
              }}
            />
          ) : null}

          {offlineSaveTarget ? (
            <SaveOfflineButton {...offlineSaveTarget} />
          ) : null}

          <BookmarkButton
            isBookmarked={isActiveParagraphBookmarked}
            onOpenBookmark={onOpenBookmark}
          />

          <IconButton
            icon={
              <span className="inline-flex items-center gap-1 text-xs font-semibold">
                <SlidersHorizontalIcon className="size-3.5" />
                <span>{t("reader.settingsShortButton")}</span>
              </span>
            }
            label={t("reader.settingsButton")}
            size="sm"
            variant="outline"
            tooltipSide="bottom"
            className="min-h-9 border-[var(--reader-border)] bg-transparent px-2.5 text-current hover:bg-current/10"
            onClick={onOpenSettings}
          />
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={t("reader.readingProgressAria", {
          percent: formatNumber(pct),
        })}
        className="h-0.5 w-full bg-[var(--reader-border)]"
      >
        <div
          className="h-full bg-[var(--reader-accent)] transition-[width] duration-150"
          style={{ width: `${pct}%` }}
        />
      </div>

      {reportContext && reportMounted ? (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetType="chapter"
          targetId={reportContext.chapterId}
          targetLabel={reportContext.chapterLabel}
          isAuthenticated={chapterSession.isAuthenticated}
          returnTo={reportContext.returnTo}
          returnFocusToRef={reportTriggerRef}
        />
      ) : null}
    </div>
  )
}
