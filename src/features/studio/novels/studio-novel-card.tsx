"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import {
  BarChart3Icon,
  BookTextIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FilePenLineIcon,
  ImageIcon,
  ListOrderedIcon,
  MessageSquareWarningIcon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { StudioNovel } from "@/lib/contracts/studio"

import { DailyViewsChart } from "./daily-views-chart"
import { NovelAppealAction } from "./novel-appeal-dialog"
import { NovelHiddenBadge, NovelStateBadge } from "./novel-state-badge"
import { formatStudioDateTime } from "./studio-novels-api"

export interface StudioNovelCardProps {
  novel: StudioNovel
  busyAction: string | null
  onSubmitForReview: (novel: StudioNovel) => void
  onWithdraw: (novel: StudioNovel) => void
  onToggleHidden: (novel: StudioNovel) => void
  onRequestDelete: (novel: StudioNovel) => void
  /**
   * Chừa chỗ cho P5-10 gắn ModerationNotice ("Vì sao không hiển thị?").
   */
  moderationNoticeSlot?: React.ReactNode
}

export function StudioNovelCard({
  novel,
  busyAction,
  onSubmitForReview,
  onWithdraw,
  onToggleHidden,
  onRequestDelete,
  moderationNoticeSlot,
}: StudioNovelCardProps) {
  const [showStats, setShowStats] = React.useState(false)
  const [brokenCoverSrc, setBrokenCoverSrc] = React.useState<string | null>(
    null
  )

  const coverSrc = novel.coverPreviewUrl ?? novel.coverUrl
  const coverBroken = Boolean(coverSrc && brokenCoverSrc === coverSrc)

  const editHref = `/studio/truyen/${encodeURIComponent(novel.id)}`
  const chaptersHref = `${editHref}/chuong`
  const glossaryHref = `${editHref}/thuat-ngu`
  const feedbackHref = `${editHref}/bao-loi-dich`

  const canSubmit = novel.state === "draft" || novel.state === "rejected"
  const canWithdraw =
    novel.state === "pending" || novel.pendingRevision !== null
  const canToggleHidden = novel.state === "approved"
  const isBusy = busyAction !== null

  const isSubmitting = busyAction === "submit"
  const isWithdrawing = busyAction === "withdraw"
  const isTogglingHidden = busyAction === "hidden"

  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row">
          {/* Ảnh bìa 2:3 — luôn dùng <img> thường vì coverPreviewUrl là signed URL ngắn hạn */}
          <div className="w-24 shrink-0 self-start sm:w-28">
            <div className="aspect-[2/3] w-full overflow-hidden rounded-lg border border-border bg-muted">
              {coverSrc && !coverBroken ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverSrc}
                  alt={t("studio.novels.card.coverAlt", { title: novel.title })}
                  loading="lazy"
                  onError={() => setBrokenCoverSrc(coverSrc)}
                  className="size-full object-cover"
                />
              ) : (
                <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground">
                  <ImageIcon aria-hidden="true" className="size-5 opacity-70" />
                  <span>{t("studio.novels.card.noCover")}</span>
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <NovelStateBadge state={novel.state} />
                {novel.isHidden ? <NovelHiddenBadge /> : null}
                {novel.pendingRevision ? (
                  <Badge
                    variant="outline"
                    className="h-6 border-info-border bg-info-bg px-2.5 text-xs font-medium text-info-text"
                  >
                    {t("studio.novels.states.pendingRevision")}
                  </Badge>
                ) : null}
                {novel.isMature ? (
                  <Badge variant="destructive" className="h-6 px-2 text-xs">
                    {t("studio.novels.states.mature")}
                  </Badge>
                ) : null}
                <Badge variant="secondary" className="h-6 px-2 text-xs">
                  {t(`studio.novels.progressStatus.${novel.status}`)}
                </Badge>
              </div>

              <div className="space-y-1">
                <h3 className="break-words text-base font-semibold leading-snug text-foreground sm:text-lg">
                  <Link
                    href={editHref}
                    className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {novel.title}
                  </Link>
                </h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {t("studio.novels.card.viewsTotal", {
                      count: formatNumber(novel.viewsTotal),
                    })}
                  </span>
                  <span>
                    {t("studio.novels.card.updatedAt", {
                      date: formatStudioDateTime(novel.updatedAt),
                    })}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">
              {t("studio.novels.card.chaptersSummary", {
                published: formatNumber(novel.chapterCounts.published),
                pending: formatNumber(novel.chapterCounts.pending),
                draft: formatNumber(novel.chapterCounts.draft),
                rejected: formatNumber(novel.chapterCounts.rejected),
              })}
            </p>

            {novel.pendingRevision ? (
              <p className="text-xs text-info-text">
                {t("studio.novels.card.pendingRevisionHint", {
                  date: formatStudioDateTime(novel.pendingRevision.createdAt),
                })}
              </p>
            ) : null}

            {/* Slot chừa sẵn cho P5-10 gắn ModerationNotice ("Vì sao không hiển thị?") */}
            {moderationNoticeSlot ? (
              <div data-slot="novel-moderation-notice">
                {moderationNoticeSlot}
              </div>
            ) : null}

            {novel.state === "rejected" && novel.lastDecision ? (
              <InlineAlert
                variant="error"
                title={t("studio.novels.card.rejectionReasonLabel")}
                description={
                  <p className="whitespace-pre-wrap break-words">
                    {novel.lastDecision.reason?.trim() ||
                      t("studio.novels.card.defaultRejectionReason")}
                  </p>
                }
                action={
                  <NovelAppealAction
                    novelId={novel.id}
                    novelTitle={novel.title}
                    queueId={novel.lastDecision.queueId}
                    canAppeal={novel.lastDecision.canAppeal}
                  />
                }
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button asChild size="sm" variant="default">
                <Link href={editHref}>
                  <FilePenLineIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("studio.novels.card.editButton")}</span>
                </Link>
              </Button>

              <Button asChild size="sm" variant="outline">
                <Link href={chaptersHref}>
                  <ListOrderedIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("studio.chapters.cardLink")}</span>
                </Link>
              </Button>

              {canSubmit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => onSubmitForReview(novel)}
                >
                  {isSubmitting ? (
                    <Spinner size="sm" />
                  ) : (
                    <SendIcon aria-hidden="true" className="size-3.5" />
                  )}
                  <span>{t("studio.novels.card.submitButton")}</span>
                </Button>
              ) : null}

              {canWithdraw ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => onWithdraw(novel)}
                >
                  {isWithdrawing ? (
                    <Spinner size="sm" />
                  ) : (
                    <Undo2Icon aria-hidden="true" className="size-3.5" />
                  )}
                  <span>
                    {novel.state === "pending"
                      ? t("studio.novels.card.withdrawButton")
                      : t("studio.novels.card.withdrawRevisionButton")}
                  </span>
                </Button>
              ) : null}

              {canToggleHidden ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => onToggleHidden(novel)}
                >
                  {isTogglingHidden ? (
                    <Spinner size="sm" />
                  ) : novel.isHidden ? (
                    <EyeIcon aria-hidden="true" className="size-3.5" />
                  ) : (
                    <EyeOffIcon aria-hidden="true" className="size-3.5" />
                  )}
                  <span>
                    {novel.isHidden
                      ? t("studio.novels.card.unhideButton")
                      : t("studio.novels.card.hideButton")}
                  </span>
                </Button>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={showStats}
                onClick={() => setShowStats((prev) => !prev)}
              >
                <BarChart3Icon aria-hidden="true" className="size-3.5" />
                <span>
                  {showStats
                    ? t("studio.novels.card.statsToggleHide")
                    : t("studio.novels.card.statsToggleShow")}
                </span>
                {showStats ? (
                  <ChevronUpIcon aria-hidden="true" className="size-3.5" />
                ) : (
                  <ChevronDownIcon aria-hidden="true" className="size-3.5" />
                )}
              </Button>

              <Button asChild size="sm" variant="ghost">
                <Link href={glossaryHref}>
                  <BookTextIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("studio.novels.card.glossaryLink")}</span>
                </Link>
              </Button>

              <Button asChild size="sm" variant="ghost">
                <Link href={feedbackHref}>
                  <MessageSquareWarningIcon
                    aria-hidden="true"
                    className="size-3.5"
                  />
                  <span>{t("studio.novels.card.feedbackLink")}</span>
                </Link>
              </Button>

              {novel.state === "approved" && !novel.isHidden ? (
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/truyen/${encodeURIComponent(novel.slug)}`}>
                    <span>{t("studio.novels.card.viewPublicLink")}</span>
                    <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
                  </Link>
                </Button>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={isBusy}
                onClick={() => onRequestDelete(novel)}
                className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
              >
                <Trash2Icon aria-hidden="true" className="size-3.5" />
                <span>{t("studio.novels.card.deleteButton")}</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Chỉ gọi GET /studio/novels/{id}/stats khi người dùng bấm mở biểu đồ */}
        {showStats ? (
          <DailyViewsChart novelId={novel.id} novelTitle={novel.title} />
        ) : null}
      </CardContent>
    </Card>
  )
}
