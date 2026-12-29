"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import {
  CheckIcon,
  ExternalLinkIcon,
  MessageSquareWarningIcon,
  PencilIcon,
  XIcon,
} from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import { StudioNovelBannerHeader } from "@/features/studio/glossary/studio-guard"
import { ParagraphEditDialog } from "@/features/studio/translation-feedback/paragraph-edit-dialog"
import type { Paginated } from "@/lib/contracts"
import type { StudioTranslationFeedback } from "@/lib/contracts/glossary"
import type { FeedbackStatus } from "@/lib/contracts/translation"

export interface FeedbackQueueProps {
  novel: {
    id: string
    slug: string
    title: string
    sourceLang: "en" | "zh" | "vi"
  }
  initialStatus: "all" | FeedbackStatus
  initialFeedback: Paginated<StudioTranslationFeedback> | null
  initialError?: { code: string; message: string } | null
  needsMfaBanner: boolean
  mfaHref: string
}

const FEEDBACK_FILTERS: readonly ("all" | FeedbackStatus)[] = [
  "open",
  "resolved",
  "dismissed",
  "all",
]

const STATUS_BADGE_STYLES: Record<FeedbackStatus, string> = {
  open: "border-warning-border bg-warning-bg text-warning-text",
  resolved: "border-success-border bg-success-bg text-success-text",
  dismissed: "border-border bg-muted text-muted-foreground",
}

const DATE_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
})

export function FeedbackQueue({
  novel,
  initialStatus,
  initialFeedback,
  initialError = null,
  needsMfaBanner,
  mfaHref,
}: FeedbackQueueProps) {
  useCjkFonts(novel.sourceLang === "zh")
  const queryClient = useQueryClient()

  const [statusFilter, setStatusFilter] = React.useState<"all" | FeedbackStatus>(
    initialStatus
  )
  const [ssrError, setSsrError] = React.useState<{
    code: string
    message: string
  } | null>(initialError)
  const [editTarget, setEditTarget] =
    React.useState<StudioTranslationFeedback | null>(null)
  const [pendingResolution, setPendingResolution] = React.useState<{
    id: string
    status: "resolved" | "dismissed"
  } | null>(null)
  const lastEditTriggerRef = React.useRef<HTMLElement | null>(null)

  const canUseSeededInitial =
    statusFilter === initialStatus && initialFeedback !== null && !ssrError

  const feedbackQuery = useInfiniteQuery({
    queryKey: ["studio-translation-feedback", novel.id, statusFilter],
    enabled: !ssrError || statusFilter !== initialStatus,
    initialPageParam: null as string | null,
    initialData: canUseSeededInitial
      ? {
          pages: [initialFeedback],
          pageParams: [null],
        }
      : undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "20" })
      if (statusFilter !== "all") {
        params.set("status", statusFilter)
      }
      if (pageParam) {
        params.set("cursor", pageParam)
      }
      return studioRequest<Paginated<StudioTranslationFeedback>>(
        `/api/v1/studio/novels/${encodeURIComponent(
          novel.id
        )}/translation-feedback?${params.toString()}`,
        { fallbackError: t("common.states.errorTitle") }
      )
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  })

  const handleParagraphSaved = async (
    savedItem: StudioTranslationFeedback,
    updatedText: string
  ) => {
    queryClient.setQueriesData<InfiniteData<Paginated<StudioTranslationFeedback>>>(
      { queryKey: ["studio-translation-feedback", novel.id] },
      (old) => {
        if (!old) return old
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.translationId === savedItem.translationId &&
              item.paragraphIndex === savedItem.paragraphIndex
                ? { ...item, translatedParagraph: updatedText }
                : item
            ),
          })),
        }
      }
    )

    await queryClient.invalidateQueries({
      queryKey: ["studio-translation-feedback", novel.id],
    })
  }

  const handleResolve = async (
    item: StudioTranslationFeedback,
    status: "resolved" | "dismissed"
  ) => {
    if (pendingResolution) return
    setPendingResolution({ id: item.id, status })

    try {
      await studioRequest<void>(
        `/api/v1/translation-feedback/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
          fallbackError: t("errors.UNKNOWN"),
        }
      )

      notify.success(
        status === "resolved"
          ? t("studio.feedback.resolvedToast", {
              paragraph: formatNumber(item.paragraphIndex + 1),
            })
          : t("studio.feedback.dismissedToast", {
              paragraph: formatNumber(item.paragraphIndex + 1),
            })
      )
      await queryClient.invalidateQueries({
        queryKey: ["studio-translation-feedback", novel.id],
      })
    } catch (error) {
      if (error instanceof StudioApiError) {
        notify.fromProblem(error.problem)
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    } finally {
      setPendingResolution(null)
    }
  }

  const items = feedbackQuery.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <div className="space-y-6">
      <StudioNovelBannerHeader
        novelTitle={novel.title}
        novelSlug={novel.slug}
        pageTitle={t("studio.feedback.pageTitle")}
        needsMfaBanner={needsMfaBanner}
        mfaHref={mfaHref}
      />

      <div
        role="group"
        aria-label={t("studio.feedback.filterLabel")}
        className="flex flex-wrap items-center gap-2"
      >
        {FEEDBACK_FILTERS.map((filterValue) => {
          const isActive = statusFilter === filterValue
          const label =
            filterValue === "all"
              ? t("studio.feedback.allStatuses")
              : t(`studio.feedback.statuses.${filterValue}`)

          return (
            <Button
              key={filterValue}
              type="button"
              size="sm"
              variant={isActive ? "primary" : "outline"}
              aria-pressed={isActive}
              onClick={() => setStatusFilter(filterValue)}
            >
              {label}
            </Button>
          )
        })}
      </div>

      {ssrError && statusFilter === initialStatus ? (
        <ErrorState
          code={ssrError.code}
          message={ssrError.message}
          onRetry={() => {
            setSsrError(null)
            void feedbackQuery.refetch()
          }}
        />
      ) : feedbackQuery.isPending ? (
        <LoadingState stage="spinner" label={t("common.actions.loading")} />
      ) : feedbackQuery.isError ? (
        <ErrorState
          code={
            feedbackQuery.error instanceof StudioApiError
              ? feedbackQuery.error.problem.code
              : "INTERNAL"
          }
          message={feedbackQuery.error.message}
          onRetry={() => void feedbackQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MessageSquareWarningIcon className="size-6" />}
          title={t("studio.feedback.emptyTitle")}
          description={t("studio.feedback.emptyDesc")}
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const isItemBusy = pendingResolution?.id === item.id
            const readerHref = `/truyen/${novel.slug}/chuong-${item.chapter.number}?p=${item.paragraphIndex}`

            return (
              <article
                key={item.id}
                className="space-y-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        {t("studio.feedback.chapterParagraph", {
                          number: formatNumber(item.chapter.number),
                          chapterTitle: item.chapter.title,
                          paragraph: formatNumber(item.paragraphIndex + 1),
                        })}
                      </h2>
                      <Badge
                        variant="outline"
                        className={STATUS_BADGE_STYLES[item.status]}
                      >
                        {t(`studio.feedback.statuses.${item.status}`)}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("studio.feedback.reporter", {
                        name:
                          item.reporter?.displayName ??
                          t("studio.feedback.reporterAnonymous"),
                      })}
                      {" · "}
                      <time dateTime={item.createdAt}>
                        {DATE_FORMATTER.format(new Date(item.createdAt))}
                      </time>
                    </p>
                  </div>

                  <Button asChild size="sm" variant="outline">
                    <Link href={readerHref}>
                      <span>{t("studio.feedback.openReaderLink")}</span>
                      <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
                    </Link>
                  </Button>
                </div>

                <div className="grid gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm md:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("studio.feedback.originalLabel")}
                    </p>
                    <p
                      lang={novel.sourceLang}
                      className="whitespace-pre-wrap text-muted-foreground"
                    >
                      {item.sourceParagraph ?? "—"}
                    </p>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("studio.feedback.translationLabel")}
                    </p>
                    <p
                      lang="vi"
                      className="whitespace-pre-wrap text-foreground"
                    >
                      {item.translatedParagraph ??
                        t("studio.feedback.missingTranslation")}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 rounded-lg border border-border/80 bg-background p-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("studio.feedback.messageLabel")}
                  </p>
                  <p className="whitespace-pre-wrap text-foreground">
                    {item.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={isItemBusy}
                    onClick={(event) => {
                      lastEditTriggerRef.current = event.currentTarget
                      setEditTarget(item)
                    }}
                  >
                    <PencilIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("studio.feedback.editParagraphButton")}</span>
                  </Button>

                  {item.status === "open" ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        loading={
                          isItemBusy &&
                          pendingResolution?.status === "resolved"
                        }
                        disabled={pendingResolution !== null}
                        onClick={() => void handleResolve(item, "resolved")}
                      >
                        <CheckIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("studio.feedback.resolveButton")}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        loading={
                          isItemBusy &&
                          pendingResolution?.status === "dismissed"
                        }
                        disabled={pendingResolution !== null}
                        onClick={() => void handleResolve(item, "dismissed")}
                      >
                        <XIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("studio.feedback.dismissButton")}</span>
                      </Button>
                    </>
                  ) : null}
                </div>
              </article>
            )
          })}

          {feedbackQuery.hasNextPage ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                loading={feedbackQuery.isFetchingNextPage}
                onClick={() => void feedbackQuery.fetchNextPage()}
              >
                {t("studio.feedback.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <ParagraphEditDialog
        feedback={editTarget}
        sourceLang={novel.sourceLang}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setEditTarget(null)
        }}
        onSaved={handleParagraphSaved}
        returnFocusToRef={lastEditTriggerRef}
      />
    </div>
  )
}
