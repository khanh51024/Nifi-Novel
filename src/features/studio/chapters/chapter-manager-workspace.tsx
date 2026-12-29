"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  ArrowUpDownIcon,
  FilePenLineIcon,
  FilePlus2Icon,
  FileUpIcon,
  RefreshCwIcon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import type { StudioChapter } from "@/lib/contracts/studio"
import {
  CHAPTER_BATCH_MAX,
  type ChapterState,
} from "@/lib/schemas/studio"

import {
  ChapterDuplicateBadge,
  ChapterPendingRevisionBadge,
  ChapterStateBadge,
} from "./chapter-badges"
import { ChapterImportDialog } from "./chapter-import-dialog"
import { ChapterReorderList } from "./chapter-reorder-list"
import { formatChapterDisplayTitle } from "./chapter-text-utils"
import {
  deleteStudioChapter,
  formatStudioDateTime,
  getStudioNovelDetail,
  listAllStudioChapters,
  listStudioChapters,
  studioChaptersQueryKeys,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  submitStudioChapters,
  withdrawStudioChapter,
} from "./studio-chapters-api"
import { ChaptersManagerSkeleton } from "./studio-chapters-skeletons"

type FilterOption = "all" | ChapterState

const FILTER_OPTIONS: ReadonlyArray<{
  value: FilterOption
  labelKey:
    | "studio.chapters.states.all"
    | "studio.chapters.states.draft"
    | "studio.chapters.states.pending"
    | "studio.chapters.states.approved"
    | "studio.chapters.states.rejected"
    | "studio.chapters.states.flagged"
}> = [
  { value: "all", labelKey: "studio.chapters.states.all" },
  { value: "draft", labelKey: "studio.chapters.states.draft" },
  { value: "pending", labelKey: "studio.chapters.states.pending" },
  { value: "approved", labelKey: "studio.chapters.states.approved" },
  { value: "rejected", labelKey: "studio.chapters.states.rejected" },
  { value: "flagged", labelKey: "studio.chapters.states.flagged" },
]

function isChapterSubmittable(chapter: StudioChapter): boolean {
  return chapter.state === "draft" || chapter.state === "rejected"
}

function isChapterWithdrawable(chapter: StudioChapter): boolean {
  return chapter.state === "pending" || chapter.pendingRevision !== null
}

function shouldShowChapterModerationNotice(chapter: StudioChapter): boolean {
  return chapter.state !== "approved" || chapter.pendingRevision !== null
}

interface ChapterGroup {
  key: string
  volume: number | null
  items: StudioChapter[]
}

function groupChaptersByVolume(chapters: StudioChapter[]): {
  hasVolumes: boolean
  groups: ChapterGroup[]
} {
  const hasVolumes = chapters.some((chapter) => chapter.volume !== null)
  if (!hasVolumes) {
    return {
      hasVolumes: false,
      groups: [{ key: "all", volume: null, items: chapters }],
    }
  }

  const groups: ChapterGroup[] = []
  for (const chapter of chapters) {
    const vol = chapter.volume
    const last = groups[groups.length - 1]
    if (last && last.volume === vol) {
      last.items.push(chapter)
    } else {
      groups.push({
        key: `${vol === null ? "none" : vol}-${groups.length}`,
        volume: vol,
        items: [chapter],
      })
    }
  }
  return { hasVolumes: true, groups }
}

export interface ChapterManagerWorkspaceProps {
  novelId: string
}

export function ChapterManagerWorkspace({
  novelId,
}: ChapterManagerWorkspaceProps) {
  const queryClient = useQueryClient()

  const [statusFilter, setStatusFilter] = React.useState<FilterOption>("all")
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(
    () => new Set()
  )
  const [importOpen, setImportOpen] = React.useState(false)
  const [reorderChapters, setReorderChapters] = React.useState<
    StudioChapter[] | null
  >(null)
  const [isLoadingReorder, setIsLoadingReorder] = React.useState(false)
  const [deleteTarget, setDeleteTarget] = React.useState<StudioChapter | null>(
    null
  )
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState<string | null>(null)

  const [actionAlert, setActionAlert] = React.useState<{
    variant: "error" | "warning" | "info"
    title: string
    description: string
    showNovelLink?: boolean
    showReload?: boolean
    items?: string[]
  } | null>(null)

  const novelQuery = useQuery({
    queryKey: studioNovelsQueryKeys.detail(novelId),
    queryFn: () => getStudioNovelDetail(novelId),
    retry: false,
  })

  useCjkFonts(novelQuery.data?.sourceLang === "zh")

  const chaptersQuery = useInfiniteQuery({
    queryKey: studioChaptersQueryKeys.list(novelId, statusFilter),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listStudioChapters(novelId, {
        status: statusFilter === "all" ? undefined : statusFilter,
        cursor: pageParam,
        limit: 20,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
  })

  const chapters = React.useMemo(() => {
    const pages = chaptersQuery.data?.pages ?? []
    const seen = new Set<string>()
    const merged: StudioChapter[] = []
    for (const page of pages) {
      for (const item of page.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id)
          merged.push(item)
        }
      }
    }
    return merged
  }, [chaptersQuery.data])

  const effectiveSelectedIds = React.useMemo(() => {
    const validIds = new Set(chapters.map((chapter) => chapter.id))
    const next = new Set<string>()
    for (const id of selectedIds) {
      if (validIds.has(id)) {
        next.add(id)
      }
    }
    return next
  }, [chapters, selectedIds])

  const refreshChapters = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: studioChaptersQueryKeys.byNovel(novelId),
      }),
      queryClient.invalidateQueries({
        queryKey: studioNovelsQueryKeys.detail(novelId),
      }),
    ])
  }, [novelId, queryClient])

  const selectedChapters = React.useMemo(
    () => chapters.filter((chapter) => effectiveSelectedIds.has(chapter.id)),
    [chapters, effectiveSelectedIds]
  )
  const submittableSelected = React.useMemo(
    () => selectedChapters.filter(isChapterSubmittable),
    [selectedChapters]
  )
  const withdrawableSelected = React.useMemo(
    () => selectedChapters.filter(isChapterWithdrawable),
    [selectedChapters]
  )

  const allSelected =
    chapters.length > 0 && effectiveSelectedIds.size === chapters.length
  const someSelected = effectiveSelectedIds.size > 0 && !allSelected

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(chapters.map((chapter) => chapter.id)))
    }
  }

  const toggleSelectOne = (chapterId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(chapterId)) {
        next.delete(chapterId)
      } else {
        next.add(chapterId)
      }
      return next
    })
  }

  const handleFilterChange = (nextFilter: FilterOption) => {
    if (reorderChapters !== null) return
    setStatusFilter(nextFilter)
    setSelectedIds(new Set())
    setActionAlert(null)
  }

  const handleSubmitChapters = async (targets: StudioChapter[]) => {
    if (targets.length === 0 || busyAction !== null) return
    setBusyAction("submit")
    setActionAlert(null)

    const requested = targets.length
    let totalSubmitted = 0

    try {
      for (let i = 0; i < targets.length; i += CHAPTER_BATCH_MAX) {
        const chunk = targets.slice(i, i + CHAPTER_BATCH_MAX)
        const result = await submitStudioChapters(
          novelId,
          chunk.map((chapter) => chapter.id)
        )
        totalSubmitted += result.submitted
      }

      if (totalSubmitted > 0) {
        notify.success(
          t("studio.chapters.bulk.submitSuccess", {
            submitted: formatNumber(totalSubmitted),
            requested: formatNumber(requested),
          })
        )
      } else {
        notify.info(
          t("studio.chapters.bulk.submitZeroNotice", {
            submitted: formatNumber(totalSubmitted),
            requested: formatNumber(requested),
          })
        )
      }

      setSelectedIds(new Set())
      await refreshChapters()
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (error.status === 409 && error.problem.code === "PENDING_REVIEW") {
          setActionAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: error.message,
            showReload: true,
          })
        } else if (error.status === 409) {
          setActionAlert({
            variant: "warning",
            title: t("studio.chapters.bulk.submitNovelRequiredTitle"),
            description: `${error.message} ${t("studio.chapters.bulk.submitNovelRequiredHint")}`,
            showNovelLink: true,
            showReload: true,
          })
        } else {
          setActionAlert({
            variant: "error",
            title: t("common.states.errorTitle"),
            description: error.message,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
    } finally {
      setBusyAction(null)
    }
  }

  const handleWithdrawChapters = async (targets: StudioChapter[]) => {
    if (targets.length === 0 || busyAction !== null) return
    setBusyAction("withdraw")
    setActionAlert(null)

    const succeededIds = new Set<string>()
    const failures: string[] = []
    let hadConflict = false

    for (const chapter of targets) {
      try {
        await withdrawStudioChapter(chapter.id)
        succeededIds.add(chapter.id)
      } catch (error) {
        if (
          error instanceof StudioNovelsApiError &&
          error.status === 409
        ) {
          hadConflict = true
        }
        const message =
          error instanceof StudioNovelsApiError
            ? error.message
            : t("common.states.errorTitle")
        failures.push(
          t("studio.chapters.bulk.withdrawItemError", {
            title: formatChapterDisplayTitle(chapter),
            message,
          })
        )
      }
    }

    if (failures.length === 0) {
      notify.success(
        t("studio.chapters.bulk.withdrawSummarySuccess", {
          succeeded: formatNumber(succeededIds.size),
          total: formatNumber(targets.length),
        })
      )
    } else {
      const summary = t("studio.chapters.bulk.withdrawSummaryPartial", {
        succeeded: formatNumber(succeededIds.size),
        total: formatNumber(targets.length),
        failed: formatNumber(failures.length),
      })
      notify.warning(summary)
      setActionAlert({
        variant: "warning",
        title: summary,
        description: hadConflict
          ? t("studio.chapters.editor.conflictReloadHint")
          : "",
        items: failures,
        showReload: hadConflict,
      })
    }

    if (succeededIds.size > 0) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        for (const id of succeededIds) {
          next.delete(id)
        }
        return next
      })
      await refreshChapters()
    }

    setBusyAction(null)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return
    setIsDeleting(true)
    setActionAlert(null)
    try {
      await deleteStudioChapter(deleteTarget.id)
      notify.success(
        t("studio.chapters.delete.success", {
          title: formatChapterDisplayTitle(deleteTarget),
        })
      )
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(deleteTarget.id)
        return next
      })
      setDeleteTarget(null)
      await refreshChapters()
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (error.status === 409) {
          setActionAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: error.message,
            showReload: true,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
      setDeleteTarget(null)
    } finally {
      setIsDeleting(false)
    }
  }

  const handleEnterReorder = async () => {
    if (statusFilter !== "all" || isLoadingReorder || busyAction !== null) {
      return
    }
    setIsLoadingReorder(true)
    setActionAlert(null)
    try {
      const allChapters = await listAllStudioChapters(novelId)
      setSelectedIds(new Set())
      setReorderChapters(allChapters)
    } catch (error) {
      const message =
        error instanceof StudioNovelsApiError
          ? error.message
          : t("studio.chapters.reorder.loadAllError")
      setActionAlert({
        variant: "error",
        title: t("studio.chapters.reorder.loadAllError"),
        description: message,
      })
      notify.error(message)
    } finally {
      setIsLoadingReorder(false)
    }
  }

  if (
    chaptersQuery.error instanceof StudioNovelsApiError &&
    chaptersQuery.error.status === 403
  ) {
    return <StudioForbiddenState />
  }

  if (chaptersQuery.isPending) {
    return <ChaptersManagerSkeleton />
  }

  if (chaptersQuery.isError) {
    const err = chaptersQuery.error
    const code =
      err instanceof StudioNovelsApiError ? err.problem.code : "INTERNAL"
    const requestId =
      err instanceof StudioNovelsApiError ? err.problem.requestId : undefined
    return (
      <ErrorState
        code={code}
        requestId={requestId}
        title={t("studio.chapters.list.errorTitle")}
        message={err instanceof Error ? err.message : undefined}
        onRetry={() => void chaptersQuery.refetch()}
      />
    )
  }

  const isReorderMode = reorderChapters !== null
  const novel = novelQuery.data
  const novelEditHref = `/studio/truyen/${encodeURIComponent(novelId)}`
  const createChapterHref = `/studio/chuong/moi?novel=${encodeURIComponent(novelId)}`
  const { hasVolumes, groups } = groupChaptersByVolume(chapters)
  const canEnterReorder =
    statusFilter === "all" && chapters.length >= 2 && !isLoadingReorder

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {t("studio.chapters.list.heading")}
          </h1>
          {novel ? (
            <p className="truncate text-sm text-muted-foreground">
              {t("studio.chapters.list.novelLabel", { title: novel.title })}
            </p>
          ) : null}
        </div>

        {!isReorderMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <Link href={createChapterHref}>
                <FilePlus2Icon aria-hidden="true" className="size-4" />
                <span>{t("studio.chapters.list.createButton")}</span>
              </Link>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null || isLoadingReorder}
              onClick={() => setImportOpen(true)}
            >
              <FileUpIcon aria-hidden="true" className="size-4" />
              <span>{t("studio.chapters.list.importButton")}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canEnterReorder || busyAction !== null}
              title={
                statusFilter !== "all"
                  ? t("studio.chapters.list.reorderDisabledHint")
                  : undefined
              }
              onClick={() => void handleEnterReorder()}
            >
              {isLoadingReorder ? (
                <Spinner size="sm" />
              ) : (
                <ArrowUpDownIcon aria-hidden="true" className="size-4" />
              )}
              <span>
                {isLoadingReorder
                  ? t("studio.chapters.reorder.loadingAll")
                  : t("studio.chapters.list.reorderButton")}
              </span>
            </Button>
          </div>
        ) : null}
      </div>

      {isReorderMode ? (
        <ChapterReorderList
          novelId={novelId}
          initialChapters={reorderChapters}
          onSaved={() => {
            setReorderChapters(null)
            void refreshChapters()
          }}
          onCancel={() => setReorderChapters(null)}
        />
      ) : (
        <>
          {novel &&
          (novel.state === "draft" || novel.state === "rejected") ? (
            <InlineAlert
              variant="info"
              title={t("studio.chapters.list.novelDraftNoticeTitle")}
              description={t("studio.chapters.list.novelDraftNoticeDesc")}
              action={
                <Button asChild size="sm" variant="outline">
                  <Link href={novelEditHref}>
                    {t("studio.chapters.list.goToNovelButton")}
                  </Link>
                </Button>
              }
            />
          ) : null}

          {actionAlert ? (
            <InlineAlert
              variant={actionAlert.variant}
              title={actionAlert.title}
              description={
                <div className="space-y-1.5">
                  {actionAlert.description ? (
                    <p className="break-words">{actionAlert.description}</p>
                  ) : null}
                  {actionAlert.items && actionAlert.items.length > 0 ? (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {actionAlert.items.map((item, idx) => (
                        <li key={idx} className="break-words">
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              }
              action={
                actionAlert.showNovelLink || actionAlert.showReload ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {actionAlert.showNovelLink ? (
                      <Button asChild size="sm" variant="default">
                        <Link href={novelEditHref}>
                          {t("studio.chapters.list.goToNovelButton")}
                        </Link>
                      </Button>
                    ) : null}
                    {actionAlert.showReload ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setActionAlert(null)
                          void refreshChapters()
                        }}
                      >
                        <RefreshCwIcon
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        <span>{t("studio.chapters.list.reloadButton")}</span>
                      </Button>
                    ) : null}
                  </div>
                ) : undefined
              }
            />
          ) : null}

          {/* Bộ lọc trạng thái */}
          <div className="space-y-2">
            <div
              role="group"
              aria-label={t("studio.chapters.list.filterAriaLabel")}
              className="flex flex-wrap items-center gap-2"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = statusFilter === opt.value
                return (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    onClick={() => handleFilterChange(opt.value)}
                    className="rounded-full"
                  >
                    {t(opt.labelKey)}
                  </Button>
                )
              })}
            </div>
            {statusFilter !== "all" ? (
              <p className="text-xs text-muted-foreground">
                {t("studio.chapters.list.reorderDisabledHint")}
              </p>
            ) : null}
          </div>

          {/* Thanh thao tác chọn nhiều */}
          {effectiveSelectedIds.size > 0 ? (
            <div
              role="region"
              aria-label={t("studio.chapters.bulk.selectedCount", {
                count: formatNumber(effectiveSelectedIds.size),
              })}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3"
            >
              <p className="text-sm font-medium text-foreground tabular-nums">
                {t("studio.chapters.bulk.selectedCount", {
                  count: formatNumber(effectiveSelectedIds.size),
                })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    submittableSelected.length === 0 || busyAction !== null
                  }
                  onClick={() =>
                    void handleSubmitChapters(submittableSelected)
                  }
                >
                  {busyAction === "submit" ? (
                    <Spinner size="sm" />
                  ) : (
                    <SendIcon aria-hidden="true" className="size-3.5" />
                  )}
                  <span>
                    {t("studio.chapters.bulk.submitButton", {
                      count: formatNumber(submittableSelected.length),
                    })}
                  </span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    withdrawableSelected.length === 0 || busyAction !== null
                  }
                  onClick={() =>
                    void handleWithdrawChapters(withdrawableSelected)
                  }
                >
                  {busyAction === "withdraw" ? (
                    <Spinner size="sm" />
                  ) : (
                    <Undo2Icon aria-hidden="true" className="size-3.5" />
                  )}
                  <span>
                    {t("studio.chapters.bulk.withdrawButton", {
                      count: formatNumber(withdrawableSelected.length),
                    })}
                  </span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busyAction !== null}
                  onClick={() => setSelectedIds(new Set())}
                >
                  {t("studio.chapters.bulk.clearSelection")}
                </Button>
              </div>
            </div>
          ) : null}

          {chapters.length === 0 ? (
            statusFilter === "all" ? (
              <EmptyState
                title={t("studio.chapters.list.emptyTitle")}
                description={t("studio.chapters.list.emptyDesc")}
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button asChild size="sm">
                      <Link href={createChapterHref}>
                        <FilePlus2Icon aria-hidden="true" className="size-4" />
                        <span>{t("studio.chapters.list.createButton")}</span>
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setImportOpen(true)}
                    >
                      <FileUpIcon aria-hidden="true" className="size-4" />
                      <span>{t("studio.chapters.list.importButton")}</span>
                    </Button>
                  </div>
                }
              />
            ) : (
              <EmptyState
                title={t("studio.chapters.list.emptyFilterTitle")}
                description={t("studio.chapters.list.emptyFilterDesc")}
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleFilterChange("all")}
                  >
                    {t("studio.chapters.list.clearFilterButton")}
                  </Button>
                }
              />
            )
          ) : (
            <div className="space-y-4">
              {/* Desktop table (md+) */}
              <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">
                    {t("studio.chapters.list.tableCaption")}
                  </caption>
                  <thead className="border-b border-border bg-muted/50 text-xs font-semibold text-muted-foreground">
                    <tr>
                      <th scope="col" className="w-11 px-3 py-3">
                        <Checkbox
                          aria-label={t("studio.chapters.list.selectAllPage")}
                          checked={
                            allSelected
                              ? true
                              : someSelected
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={toggleSelectAll}
                        />
                      </th>
                      <th scope="col" className="w-16 px-3 py-3">
                        {t("studio.chapters.list.columns.number")}
                      </th>
                      <th scope="col" className="px-3 py-3">
                        {t("studio.chapters.list.columns.title")}
                      </th>
                      <th scope="col" className="w-24 px-3 py-3">
                        {t("studio.chapters.list.columns.volume")}
                      </th>
                      <th scope="col" className="w-36 px-3 py-3">
                        {t("studio.chapters.list.columns.state")}
                      </th>
                      <th scope="col" className="w-28 px-3 py-3 text-right">
                        {t("studio.chapters.list.columns.chars")}
                      </th>
                      <th scope="col" className="w-40 px-3 py-3">
                        {t("studio.chapters.list.columns.updatedAt")}
                      </th>
                      <th scope="col" className="w-56 px-3 py-3 text-right">
                        {t("studio.chapters.list.columns.actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {groups.map((group) => (
                      <React.Fragment key={group.key}>
                        {hasVolumes ? (
                          <tr className="bg-muted/30">
                            <th
                              colSpan={8}
                              scope="colgroup"
                              className="px-3 py-2 text-xs font-semibold text-foreground"
                            >
                              {group.volume !== null
                                ? t("studio.chapters.volumeHeading", {
                                    volume: formatNumber(group.volume),
                                  })
                                : t("studio.chapters.noVolumeHeading")}
                            </th>
                          </tr>
                        ) : null}

                        {group.items.map((chapter) => {
                          const displayTitle =
                            formatChapterDisplayTitle(chapter)
                          const editHref = `/studio/chuong/${encodeURIComponent(chapter.id)}?novel=${encodeURIComponent(novelId)}`
                          const canSubmit = isChapterSubmittable(chapter)
                          const canWithdraw = isChapterWithdrawable(chapter)

                          return (
                            <tr
                              key={chapter.id}
                              className="align-top transition-colors hover:bg-muted/20"
                            >
                              <td className="px-3 py-3">
                                <Checkbox
                                  aria-label={t(
                                    "studio.chapters.list.selectChapter",
                                    { title: displayTitle }
                                  )}
                                  checked={effectiveSelectedIds.has(chapter.id)}
                                  onCheckedChange={() =>
                                    toggleSelectOne(chapter.id)
                                  }
                                />
                              </td>
                              <td className="px-3 py-3 font-medium text-muted-foreground tabular-nums">
                                #{formatNumber(chapter.number)}
                              </td>
                              <td className="px-3 py-3">
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Link
                                      href={editHref}
                                      className="font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                                    >
                                      {displayTitle}
                                    </Link>
                                    {chapter.label ? (
                                      <Badge
                                        variant="secondary"
                                        className="h-5 px-1.5 text-xs"
                                      >
                                        {chapter.label}
                                      </Badge>
                                    ) : null}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {chapter.pendingRevision ? (
                                      <ChapterPendingRevisionBadge />
                                    ) : null}
                                    {chapter.duplicateWarning ? (
                                      <ChapterDuplicateBadge
                                        warning={chapter.duplicateWarning}
                                      />
                                    ) : null}
                                  </div>

                                  {chapter.state === "rejected" &&
                                  chapter.lastDecision?.reason ? (
                                    <p className="text-xs text-destructive-text break-words">
                                      {t(
                                        "studio.chapters.list.rejectionReason",
                                        {
                                          reason: chapter.lastDecision.reason,
                                        }
                                      )}
                                    </p>
                                  ) : null}

                                  {shouldShowChapterModerationNotice(
                                    chapter
                                  ) ? (
                                    <div data-slot="chapter-moderation-notice">
                                      <ModerationNotice
                                        targetType="chapter"
                                        targetId={chapter.id}
                                        novelId={novelId}
                                        size="xs"
                                      />
                                    </div>
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-muted-foreground tabular-nums">
                                {chapter.volume !== null
                                  ? t("studio.chapters.volumeBadge", {
                                      volume: formatNumber(chapter.volume),
                                    })
                                  : "—"}
                              </td>
                              <td className="px-3 py-3">
                                <ChapterStateBadge state={chapter.state} />
                              </td>
                              <td className="px-3 py-3 text-right text-muted-foreground tabular-nums">
                                {formatNumber(chapter.charCount)}
                              </td>
                              <td className="px-3 py-3 text-xs text-muted-foreground tabular-nums">
                                {formatStudioDateTime(chapter.updatedAt)}
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                  <Button
                                    asChild
                                    size="sm"
                                    variant="outline"
                                  >
                                    <Link href={editHref}>
                                      <FilePenLineIcon
                                        aria-hidden="true"
                                        className="size-3.5"
                                      />
                                      <span>
                                        {chapter.state === "pending"
                                          ? t("studio.chapters.list.viewAction")
                                          : t("studio.chapters.list.editAction")}
                                      </span>
                                    </Link>
                                  </Button>

                                  {canSubmit ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      disabled={busyAction !== null}
                                      onClick={() =>
                                        void handleSubmitChapters([chapter])
                                      }
                                    >
                                      <SendIcon
                                        aria-hidden="true"
                                        className="size-3.5"
                                      />
                                      <span>
                                        {t("studio.chapters.list.submitAction")}
                                      </span>
                                    </Button>
                                  ) : null}

                                  {canWithdraw ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      disabled={busyAction !== null}
                                      onClick={() =>
                                        void handleWithdrawChapters([chapter])
                                      }
                                    >
                                      <Undo2Icon
                                        aria-hidden="true"
                                        className="size-3.5"
                                      />
                                      <span>
                                        {chapter.state === "pending"
                                          ? t(
                                              "studio.chapters.list.withdrawAction"
                                            )
                                          : t(
                                              "studio.chapters.list.withdrawRevisionAction"
                                            )}
                                      </span>
                                    </Button>
                                  ) : null}

                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={busyAction !== null}
                                    onClick={() => setDeleteTarget(chapter)}
                                    aria-label={`${t("studio.chapters.list.deleteAction")} ${displayTitle}`}
                                    className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                                  >
                                    <Trash2Icon
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile card list (< md, tối ưu cho 375px) */}
              <div className="space-y-4 md:hidden">
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <Checkbox
                    id="studio-chapters-select-all-mobile"
                    checked={
                      allSelected
                        ? true
                        : someSelected
                          ? "indeterminate"
                          : false
                    }
                    onCheckedChange={toggleSelectAll}
                  />
                  <label
                    htmlFor="studio-chapters-select-all-mobile"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("studio.chapters.list.selectAllPage")}
                  </label>
                </div>

                {groups.map((group) => (
                  <div key={group.key} className="space-y-3">
                    {hasVolumes ? (
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {group.volume !== null
                          ? t("studio.chapters.volumeHeading", {
                              volume: formatNumber(group.volume),
                            })
                          : t("studio.chapters.noVolumeHeading")}
                      </h2>
                    ) : null}

                    {group.items.map((chapter) => {
                      const displayTitle = formatChapterDisplayTitle(chapter)
                      const editHref = `/studio/chuong/${encodeURIComponent(chapter.id)}?novel=${encodeURIComponent(novelId)}`
                      const canSubmit = isChapterSubmittable(chapter)
                      const canWithdraw = isChapterWithdrawable(chapter)

                      return (
                        <Card key={chapter.id}>
                          <CardContent className="space-y-3 p-4">
                            <div className="flex items-start gap-3">
                              <Checkbox
                                className="mt-1"
                                aria-label={t(
                                  "studio.chapters.list.selectChapter",
                                  { title: displayTitle }
                                )}
                                checked={selectedIds.has(chapter.id)}
                                onCheckedChange={() =>
                                  toggleSelectOne(chapter.id)
                                }
                              />
                              <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                                    #{formatNumber(chapter.number)}
                                  </span>
                                  <ChapterStateBadge state={chapter.state} />
                                  {chapter.volume !== null ? (
                                    <Badge
                                      variant="outline"
                                      className="h-5 px-1.5 text-xs"
                                    >
                                      {t("studio.chapters.volumeBadge", {
                                        volume: formatNumber(chapter.volume),
                                      })}
                                    </Badge>
                                  ) : null}
                                  {chapter.label ? (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 px-1.5 text-xs"
                                    >
                                      {chapter.label}
                                    </Badge>
                                  ) : null}
                                </div>

                                <Link
                                  href={editHref}
                                  className="block break-words text-sm font-semibold text-foreground hover:underline"
                                >
                                  {displayTitle}
                                </Link>

                                {chapter.pendingRevision ||
                                chapter.duplicateWarning ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {chapter.pendingRevision ? (
                                      <ChapterPendingRevisionBadge />
                                    ) : null}
                                    {chapter.duplicateWarning ? (
                                      <ChapterDuplicateBadge
                                        warning={chapter.duplicateWarning}
                                      />
                                    ) : null}
                                  </div>
                                ) : null}

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                                  <span>
                                    {t("studio.chapters.charCount", {
                                      count: formatNumber(chapter.charCount),
                                    })}
                                  </span>
                                  <span>
                                    {formatStudioDateTime(chapter.updatedAt)}
                                  </span>
                                </div>

                                {chapter.state === "rejected" &&
                                chapter.lastDecision?.reason ? (
                                  <p className="text-xs text-destructive-text break-words">
                                    {t("studio.chapters.list.rejectionReason", {
                                      reason: chapter.lastDecision.reason,
                                    })}
                                  </p>
                                ) : null}

                                {shouldShowChapterModerationNotice(chapter) ? (
                                  <div data-slot="chapter-moderation-notice">
                                    <ModerationNotice
                                      targetType="chapter"
                                      targetId={chapter.id}
                                      novelId={novelId}
                                      size="xs"
                                    />
                                  </div>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
                              <Button asChild size="sm" variant="outline">
                                <Link href={editHref}>
                                  <FilePenLineIcon
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  <span>
                                    {chapter.state === "pending"
                                      ? t("studio.chapters.list.viewAction")
                                      : t("studio.chapters.list.editAction")}
                                  </span>
                                </Link>
                              </Button>

                              {canSubmit ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    void handleSubmitChapters([chapter])
                                  }
                                >
                                  <SendIcon
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  <span>
                                    {t("studio.chapters.list.submitAction")}
                                  </span>
                                </Button>
                              ) : null}

                              {canWithdraw ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    void handleWithdrawChapters([chapter])
                                  }
                                >
                                  <Undo2Icon
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  <span>
                                    {chapter.state === "pending"
                                      ? t("studio.chapters.list.withdrawAction")
                                      : t(
                                          "studio.chapters.list.withdrawRevisionAction"
                                        )}
                                  </span>
                                </Button>
                              ) : null}

                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={busyAction !== null}
                                onClick={() => setDeleteTarget(chapter)}
                                className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                              >
                                <Trash2Icon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>
                                  {t("studio.chapters.list.deleteAction")}
                                </span>
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t("studio.chapters.list.loadedSummary", {
                    count: formatNumber(chapters.length),
                  })}
                </p>

                {chaptersQuery.hasNextPage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={chaptersQuery.isFetchingNextPage}
                    onClick={() => void chaptersQuery.fetchNextPage()}
                  >
                    {chaptersQuery.isFetchingNextPage ? (
                      <>
                        <Spinner size="sm" />
                        <span>{t("studio.chapters.list.loadingMore")}</span>
                      </>
                    ) : (
                      t("studio.chapters.list.loadMore")
                    )}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      <ChapterImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        novelId={novelId}
        onChaptersCreated={() => void refreshChapters()}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isDeleting) {
            setDeleteTarget(null)
          }
        }}
        title={t("studio.chapters.delete.title")}
        description={
          deleteTarget
            ? t("studio.chapters.delete.description", {
                title: formatChapterDisplayTitle(deleteTarget),
              })
            : ""
        }
        confirmLabel={t("studio.chapters.delete.confirmLabel")}
        destructive
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
