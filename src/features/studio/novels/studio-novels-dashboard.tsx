"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { BookOpenIcon, PlusIcon } from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { LoadingState } from "@/components/common/loading-state"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { StudioNovel } from "@/lib/contracts/studio"
import type { NovelState } from "@/lib/schemas/studio"

import { StudioNovelCard } from "./studio-novel-card"
import {
  deleteStudioNovel,
  listStudioNovels,
  setStudioNovelHidden,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  submitStudioNovel,
  withdrawStudioNovel,
} from "./studio-novels-api"
import { StudioDashboardSkeleton } from "./studio-novels-skeletons"

type FilterState = "all" | NovelState

const FILTER_OPTIONS: ReadonlyArray<{
  value: FilterState
  labelKey:
    | "studio.novels.filters.all"
    | "studio.novels.filters.draft"
    | "studio.novels.filters.pending"
    | "studio.novels.filters.approved"
    | "studio.novels.filters.rejected"
    | "studio.novels.filters.flagged"
}> = [
  { value: "all", labelKey: "studio.novels.filters.all" },
  { value: "draft", labelKey: "studio.novels.filters.draft" },
  { value: "pending", labelKey: "studio.novels.filters.pending" },
  { value: "approved", labelKey: "studio.novels.filters.approved" },
  { value: "rejected", labelKey: "studio.novels.filters.rejected" },
  { value: "flagged", labelKey: "studio.novels.filters.flagged" },
]

function shouldShowNovelModerationNotice(novel: StudioNovel): boolean {
  return (
    novel.state !== "approved" ||
    novel.isHidden ||
    novel.pendingRevision !== null ||
    novel.chapterCounts.published === 0
  )
}

export interface StudioNovelsDashboardProps {
  /**
   * Chừa chỗ cho P5-10 truyền hàm render ModerationNotice cho từng thẻ truyện.
   */
  renderModerationNotice?: (novel: StudioNovel) => React.ReactNode
}

export function StudioNovelsDashboard({
  renderModerationNotice,
}: StudioNovelsDashboardProps) {
  const queryClient = useQueryClient()
  const [filterState, setFilterState] = React.useState<FilterState>("all")
  const [busyMap, setBusyMap] = React.useState<Record<string, string>>({})
  const [deleteTarget, setDeleteTarget] = React.useState<StudioNovel | null>(
    null
  )

  const setNovelBusy = React.useCallback((id: string, action: string | null) => {
    setBusyMap((prev) => {
      if (action === null) {
        const next = { ...prev }
        delete next[id]
        return next
      }
      return { ...prev, [id]: action }
    })
  }, [])

  const novelsQuery = useInfiniteQuery({
    queryKey: studioNovelsQueryKeys.list(filterState),
    queryFn: ({ pageParam }) =>
      listStudioNovels({
        state: filterState === "all" ? undefined : filterState,
        cursor: pageParam ?? undefined,
        limit: 20,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    retry: (failureCount, error) =>
      !(
        error instanceof StudioNovelsApiError &&
        error.status >= 400 &&
        error.status < 500
      ) && failureCount < 2,
  })

  const invalidateAll = React.useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: studioNovelsQueryKeys.all,
    })
  }, [queryClient])

  const submitMutation = useMutation({
    mutationFn: (novel: StudioNovel) => submitStudioNovel(novel.id),
    onMutate: (novel) => {
      setNovelBusy(novel.id, "submit")
    },
    onSuccess: async (_data, novel) => {
      notify.success(
        t("studio.novels.actions.submitSuccess", { title: novel.title })
      )
      await invalidateAll()
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
    onSettled: (_data, _err, novel) => {
      setNovelBusy(novel.id, null)
    },
  })

  const withdrawMutation = useMutation({
    mutationFn: (novel: StudioNovel) => withdrawStudioNovel(novel.id),
    onMutate: (novel) => {
      setNovelBusy(novel.id, "withdraw")
    },
    onSuccess: async (result, novel) => {
      notify.success(
        result.withdrawn === "revision"
          ? t("studio.novels.actions.withdrawRevisionSuccess", {
              title: novel.title,
            })
          : t("studio.novels.actions.withdrawSubmissionSuccess", {
              title: novel.title,
            })
      )
      await invalidateAll()
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
    onSettled: (_data, _err, novel) => {
      setNovelBusy(novel.id, null)
    },
  })

  const hiddenMutation = useMutation({
    mutationFn: (novel: StudioNovel) =>
      setStudioNovelHidden(novel.id, !novel.isHidden),
    onMutate: (novel) => {
      setNovelBusy(novel.id, "hidden")
    },
    onSuccess: async (_data, novel) => {
      notify.success(
        novel.isHidden
          ? t("studio.novels.actions.unhideSuccess", { title: novel.title })
          : t("studio.novels.actions.hideSuccess", { title: novel.title })
      )
      await invalidateAll()
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
    onSettled: (_data, _err, novel) => {
      setNovelBusy(novel.id, null)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (novel: StudioNovel) => deleteStudioNovel(novel.id),
    onMutate: (novel) => {
      setNovelBusy(novel.id, "delete")
    },
    onSuccess: async (_data, novel) => {
      setDeleteTarget(null)
      notify.success(
        t("studio.novels.deleteConfirm.successToast", { title: novel.title })
      )
      await invalidateAll()
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
    onSettled: (_data, _err, novel) => {
      setNovelBusy(novel.id, null)
    },
  })

  const novels = React.useMemo(
    () => novelsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [novelsQuery.data]
  )

  return (
    <section aria-labelledby="studio-novels-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1
            id="studio-novels-heading"
            className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
          >
            {t("studio.novels.pageTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("studio.novels.pageSubtitle")}
          </p>
        </div>

        <Button asChild size="default">
          <Link href="/studio/truyen/moi">
            <PlusIcon aria-hidden="true" className="size-4" />
            <span>{t("studio.novels.createButton")}</span>
          </Link>
        </Button>
      </div>

      <Tabs
        value={filterState}
        onValueChange={(value) => setFilterState(value as FilterState)}
        className="space-y-4"
      >
        <TabsList
          aria-label={t("studio.novels.filterAriaLabel")}
          className="h-auto w-full flex-wrap justify-start gap-1 p-1 sm:w-fit"
        >
          {FILTER_OPTIONS.map((option) => (
            <TabsTrigger
              key={option.value}
              value={option.value}
              className="min-h-8 flex-none px-3 py-1.5"
            >
              {t(option.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={filterState} className="mt-0">
          {novelsQuery.isPending ? (
            <LoadingState
              isLoading
              label={t("studio.novels.list.loading")}
              skeleton={<StudioDashboardSkeleton />}
            />
          ) : novelsQuery.isError ? (
            <ErrorState
              code={
                novelsQuery.error instanceof StudioNovelsApiError
                  ? novelsQuery.error.problem.code
                  : "INTERNAL"
              }
              title={t("studio.novels.list.errorTitle")}
              message={
                novelsQuery.error instanceof StudioNovelsApiError
                  ? novelsQuery.error.message
                  : undefined
              }
              requestId={
                novelsQuery.error instanceof StudioNovelsApiError
                  ? novelsQuery.error.problem.requestId
                  : undefined
              }
              onRetry={() => {
                void novelsQuery.refetch()
              }}
            />
          ) : novels.length === 0 ? (
            filterState === "all" ? (
              <EmptyState
                icon={<BookOpenIcon className="size-5" />}
                title={t("studio.novels.list.emptyFirstTitle")}
                description={t("studio.novels.list.emptyFirstDesc")}
                action={
                  <Button asChild>
                    <Link href="/studio/truyen/moi">
                      <PlusIcon aria-hidden="true" className="size-4" />
                      <span>{t("studio.novels.createButton")}</span>
                    </Link>
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<BookOpenIcon className="size-5" />}
                title={t("studio.novels.list.emptyFilteredTitle", {
                  state: t(`studio.novels.filters.${filterState}`),
                })}
                description={t("studio.novels.list.emptyFilteredDesc")}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFilterState("all")}
                  >
                    {t("studio.novels.list.resetFilterButton")}
                  </Button>
                }
              />
            )
          ) : (
            <div className="space-y-4">
              <p aria-live="polite" className="sr-only">
                {t("studio.novels.list.countAnnouncement", {
                  count: formatNumber(novels.length),
                })}
              </p>

              <div className="space-y-4">
                {novels.map((novel) => (
                  <StudioNovelCard
                    key={novel.id}
                    novel={novel}
                    busyAction={busyMap[novel.id] ?? null}
                    onSubmitForReview={(target) => submitMutation.mutate(target)}
                    onWithdraw={(target) => withdrawMutation.mutate(target)}
                    onToggleHidden={(target) => hiddenMutation.mutate(target)}
                    onRequestDelete={(target) => setDeleteTarget(target)}
                    moderationNoticeSlot={
                      renderModerationNotice
                        ? renderModerationNotice(novel)
                        : shouldShowNovelModerationNotice(novel) ? (
                            <ModerationNotice
                              targetType="novel"
                              targetId={novel.id}
                            />
                          ) : null
                    }
                  />
                ))}
              </div>

              {novelsQuery.hasNextPage ? (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={novelsQuery.isFetchingNextPage}
                    onClick={() => {
                      void novelsQuery.fetchNextPage()
                    }}
                  >
                    {novelsQuery.isFetchingNextPage ? (
                      <>
                        <Spinner size="sm" />
                        <span>{t("common.actions.loading")}</span>
                      </>
                    ) : (
                      t("studio.novels.list.loadMore")
                    )}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t("studio.novels.deleteConfirm.title", {
          title: deleteTarget?.title ?? "",
        })}
        description={t("studio.novels.deleteConfirm.description")}
        confirmLabel={t("studio.novels.deleteConfirm.confirmLabel")}
        destructive
        requireTyping={deleteTarget?.title}
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget)
          }
        }}
      />
    </section>
  )
}
