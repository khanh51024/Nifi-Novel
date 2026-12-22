"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { BookOpenIcon, FlagIcon, PlayIcon } from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { FavoriteButton } from "@/features/novel/favorite-button"
import { useGuestNovelChapter } from "@/features/novel/guest-novel-history"
import type { TocItem } from "@/lib/contracts/catalog"

const ReportDialog = dynamic(
  () =>
    import("@/features/reports/report-dialog").then((mod) => mod.ReportDialog),
  { ssr: false }
)

export interface NovelActionsProps {
  novelId: string
  novelSlug: string
  novelTitle?: string
  firstChapter: TocItem | null
  latestChapter: TocItem | null
  initialFavoriteCount: number
  initialFavorited: boolean
  isAuthenticated: boolean
  serverHistoryChapterNumber: number | null
}

export function NovelActions({
  novelId,
  novelSlug,
  novelTitle,
  firstChapter,
  latestChapter,
  initialFavoriteCount,
  initialFavorited,
  isAuthenticated,
  serverHistoryChapterNumber,
}: NovelActionsProps) {
  const [reportOpen, setReportOpen] = React.useState(false)
  const [reportMounted, setReportMounted] = React.useState(false)
  const reportTriggerRef = React.useRef<HTMLButtonElement>(null)
  const guestChapterNumber = useGuestNovelChapter(novelId, !isAuthenticated)
  const continueChapterNumber = isAuthenticated
    ? serverHistoryChapterNumber
    : guestChapterNumber

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {continueChapterNumber !== null ? (
          <>
            <Button asChild variant="primary" size="lg">
              <Link
                href={`/truyen/${novelSlug}/chuong-${continueChapterNumber}`}
                prefetch={false}
              >
                <PlayIcon aria-hidden="true" className="size-4" />
                <span>
                  {t("novel.continueReading", {
                    number: formatNumber(continueChapterNumber),
                  })}
                </span>
              </Link>
            </Button>

            {firstChapter ? (
              <Button asChild variant="outline" size="lg">
                <Link
                  href={`/truyen/${novelSlug}/chuong-${firstChapter.number}`}
                  prefetch={false}
                >
                  <BookOpenIcon aria-hidden="true" className="size-4" />
                  <span>{t("novel.readFromStart")}</span>
                </Link>
              </Button>
            ) : null}
          </>
        ) : firstChapter ? (
          <Button asChild variant="primary" size="lg">
            <Link
              href={`/truyen/${novelSlug}/chuong-${firstChapter.number}`}
              prefetch={false}
            >
              <BookOpenIcon aria-hidden="true" className="size-4" />
              <span>{t("novel.readFromStart")}</span>
            </Link>
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="lg" disabled>
            <BookOpenIcon aria-hidden="true" className="size-4" />
            <span>{t("novel.noPublicChaptersBtn")}</span>
          </Button>
        )}

        <FavoriteButton
          novelId={novelId}
          novelSlug={novelSlug}
          initialFavorited={initialFavorited}
          initialFavoriteCount={initialFavoriteCount}
          isAuthenticated={isAuthenticated}
        />

        <Button
          ref={reportTriggerRef}
          type="button"
          variant="ghost"
          size="lg"
          onClick={() => {
            React.startTransition(() => {
              setReportMounted(true)
              setReportOpen(true)
            })
          }}
          className="text-muted-foreground hover:text-foreground"
        >
          <FlagIcon aria-hidden="true" className="size-4" />
          <span>{t("reports.reportNovelButton")}</span>
        </Button>
      </div>

      {reportMounted ? (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetType="novel"
          targetId={novelId}
          targetLabel={novelTitle}
          isAuthenticated={isAuthenticated}
          returnTo={`/truyen/${novelSlug}`}
          returnFocusToRef={reportTriggerRef}
        />
      ) : null}

      {latestChapter ? (
        <p className="text-xs text-muted-foreground sm:text-sm">
          <Link
            href={`/truyen/${novelSlug}/chuong-${latestChapter.number}`}
            prefetch={false}
            className="underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {t("novel.latestChapterLink", {
              title: latestChapter.title,
            })}
          </Link>
        </p>
      ) : null}
    </div>
  )
}
