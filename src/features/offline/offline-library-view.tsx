"use client"

import "@/components/i18n/register-offline"
import * as React from "react"
import Link from "next/link"
import {
  BookOpenIcon,
  HardDriveIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { InlineAlert } from "@/components/common/inline-alert"
import {
  formatDate,
  formatNumber,
  formatRelativeTime,
  t,
} from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  isOfflineChapterExpired,
  MAX_OFFLINE_BYTES,
  MAX_OFFLINE_CHAPTERS,
  type OfflineChapterRecord,
} from "@/features/offline/offline-db"
import { formatChapterHeading } from "@/features/reader/chapter-heading"

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${formatNumber(bytes / (1024 * 1024), {
      maximumFractionDigits: 2,
    })} MB`
  }
  return `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} KB`
}

export interface OfflineLibraryViewProps {
  chapters: readonly OfflineChapterRecord[]
  isOnline: boolean
  verifying: boolean
  deletingAll: boolean
  onOpenChapter: (chapter: OfflineChapterRecord) => void
  onDeleteChapter: (chapter: OfflineChapterRecord) => void
  onDeleteAll: () => void
  onVerifyOnline: () => void
}

export function OfflineLibraryView({
  chapters,
  isOnline,
  verifying,
  deletingAll,
  onOpenChapter,
  onDeleteChapter,
  onDeleteAll,
  onVerifyOnline,
}: OfflineLibraryViewProps) {
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false)
  const deleteAllButtonRef = React.useRef<HTMLButtonElement>(null)

  const totalBytes = chapters.reduce((sum, item) => sum + item.byteSize, 0)
  const usedMb = formatNumber(totalBytes / (1024 * 1024), {
    maximumFractionDigits: 2,
  })
  const maxMb = formatNumber(MAX_OFFLINE_BYTES / (1024 * 1024))

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("offline.page.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("offline.page.description")}
          </p>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <HardDriveIcon aria-hidden="true" className="size-3.5" />
            <span>
              {t("offline.page.storageSummary", {
                count: formatNumber(chapters.length),
                maxCount: formatNumber(MAX_OFFLINE_CHAPTERS),
                usedMb,
                maxMb,
              })}
            </span>
          </p>
        </div>

        {chapters.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!isOnline || verifying}
              onClick={onVerifyOnline}
              className="min-h-9 gap-1.5"
            >
              <RefreshCwIcon
                aria-hidden="true"
                className={`size-4 ${verifying ? "motion-safe:animate-spin" : ""}`}
              />
              <span>
                {verifying
                  ? t("offline.page.verifying")
                  : t("offline.page.verifyAction")}
              </span>
            </Button>

            <Button
              ref={deleteAllButtonRef}
              type="button"
              variant="destructive"
              size="sm"
              disabled={deletingAll}
              onClick={() => setConfirmClearOpen(true)}
              className="min-h-9 gap-1.5"
            >
              <Trash2Icon aria-hidden="true" className="size-4" />
              <span>{t("offline.page.deleteAll")}</span>
            </Button>
          </div>
        ) : null}
      </header>

      {chapters.length === 0 ? (
        <EmptyState
          icon={<BookOpenIcon className="size-5" />}
          title={t("offline.page.emptyTitle")}
          description={t("offline.page.emptyDesc")}
          action={
            <Button asChild variant="default" className="min-h-9">
              <Link href="/tim-kiem">{t("offline.page.exploreAction")}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {chapters.map((chapter) => {
            const expired = isOfflineChapterExpired(chapter)
            const heading =
              chapter.translation?.title?.trim()
                ? formatChapterHeading({
                    number: chapter.chapterNumber,
                    label: chapter.chapterLabel,
                    title: chapter.translation.title,
                  })
                : formatChapterHeading({
                    number: chapter.chapterNumber,
                    label: chapter.chapterLabel,
                    title: chapter.chapterTitle,
                  })

            return (
              <li key={chapter.chapterId}>
                <Card>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-xs font-medium text-muted-foreground">
                          {chapter.novelTitle}
                        </p>
                        <h2 className="text-base font-semibold leading-snug text-foreground">
                          {heading}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                          <span>
                            {t("offline.page.savedAtMeta", {
                              date: formatDate(chapter.savedAt),
                            })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t("offline.page.verifiedAtMeta", {
                              time: formatRelativeTime(chapter.lastVerifiedAt),
                            })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t("offline.page.sizeMeta", {
                              size: formatBytes(chapter.byteSize),
                            })}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {chapter.sourceLang !== "vi" ? (
                            <Badge variant="secondary">
                              {chapter.translation
                                ? t("offline.page.hasTranslationBadge")
                                : t("offline.page.originalOnlyBadge")}
                            </Badge>
                          ) : null}
                          {expired ? (
                            <Badge variant="destructive">
                              {t("offline.page.expiredBadge")}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          disabled={expired}
                          onClick={() => onOpenChapter(chapter)}
                          className="min-h-9"
                        >
                          {t("offline.page.openChapter")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={t("offline.page.deleteOneAria", {
                            chapter: heading,
                          })}
                          onClick={() => onDeleteChapter(chapter)}
                          className="min-h-9 gap-1.5"
                        >
                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                          <span>{t("offline.page.deleteOne")}</span>
                        </Button>
                      </div>
                    </div>

                    {expired ? (
                      <InlineAlert
                        variant="warning"
                        description={t("offline.page.expiredNotice")}
                      />
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title={t("offline.page.deleteAllTitle")}
        description={t("offline.page.deleteAllDesc")}
        confirmLabel={t("offline.page.deleteAllConfirm")}
        destructive
        loading={deletingAll}
        returnFocusToRef={deleteAllButtonRef}
        onConfirm={() => {
          setConfirmClearOpen(false)
          onDeleteAll()
        }}
      />
    </div>
  )
}
