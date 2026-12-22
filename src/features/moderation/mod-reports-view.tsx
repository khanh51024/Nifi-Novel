"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { FlagIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  decideModReportItem,
  fetchModReports,
  ModApiError,
  setModCommentVisibility,
  shouldRetryModQuery,
} from "@/features/moderation/mod-api"
import { ModCommentVisibilityDialog } from "@/features/moderation/mod-comment-visibility-dialog"
import {
  getReportStatusLabel,
  getTargetTypeLabel,
} from "@/features/moderation/mod-format"
import { ModMfaState } from "@/features/moderation/mod-guard"
import { ModReportCard } from "@/features/moderation/mod-report-card"
import { ModReportDecisionDialog } from "@/features/moderation/mod-report-decision-dialog"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import { targetTypeSchema, type TargetType } from "@/lib/contracts/community"
import {
  reportStatusSchema,
  type ModReport,
  type ModReportPage,
  type ReportStatus,
} from "@/lib/contracts/moderation"

const ALL_VALUE = "__all__"

function removeReportFromPages(
  data: InfiniteData<ModReportPage, string | undefined> | undefined,
  reportId: string
): InfiniteData<ModReportPage, string | undefined> | undefined {
  if (!data) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((entry) => entry.id !== reportId),
    })),
  }
}

function updateReportInPages(
  data: InfiniteData<ModReportPage, string | undefined> | undefined,
  reportId: string,
  updater: (report: ModReport) => ModReport
): InfiniteData<ModReportPage, string | undefined> | undefined {
  if (!data) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((entry) =>
        entry.id === reportId ? updater(entry) : entry
      ),
    })),
  }
}

function updateCommentVisibilityInPages(
  data: InfiniteData<ModReportPage, string | undefined> | undefined,
  commentId: string,
  visible: boolean
): InfiniteData<ModReportPage, string | undefined> | undefined {
  if (!data) return data
  const nextStatus = visible ? "approved" : "rejected"
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((entry) =>
        entry.targetType === "comment" && entry.targetId === commentId
          ? {
              ...entry,
              target: {
                ...entry.target,
                moderationStatus: nextStatus,
              },
            }
          : entry
      ),
    })),
  }
}

export function ModReportsView() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const statusSelectId = React.useId()
  const typeSelectId = React.useId()

  const [status, setStatus] = React.useState<ReportStatus | undefined>("open")
  const [targetType, setTargetType] = React.useState<TargetType | undefined>(
    undefined
  )

  const [decisionDialog, setDecisionDialog] = React.useState<{
    open: boolean
    report: ModReport | null
    action: "dismiss" | "uphold"
  }>({
    open: false,
    report: null,
    action: "dismiss",
  })
  const [decisionError, setDecisionError] = React.useState<
    ModApiError | Error | null
  >(null)

  const [visibilityDialog, setVisibilityDialog] = React.useState<{
    open: boolean
    report: ModReport | null
    visible: boolean
  }>({
    open: false,
    report: null,
    visible: false,
  })
  const [visibilityError, setVisibilityError] = React.useState<
    ModApiError | Error | null
  >(null)

  const queryKey = React.useMemo(
    () =>
      [
        "mod",
        "reports",
        { status: status ?? null, targetType: targetType ?? null },
      ] as const,
    [status, targetType]
  )

  const reportsQuery = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchModReports({
        status,
        targetType,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: shouldRetryModQuery,
  })

  React.useEffect(() => {
    if (
      reportsQuery.error instanceof ModApiError &&
      reportsQuery.error.isUnauthenticated
    ) {
      router.replace("/dang-nhap?next=%2Fmod%2Fbao-cao")
    }
  }, [reportsQuery.error, router])

  const decisionMutation = useMutation({
    mutationFn: async (vars: {
      report: ModReport
      action: "dismiss" | "uphold"
      note: string | null
    }) => {
      await decideModReportItem(vars.report.id, {
        action: vars.action,
        note: vars.note,
      })
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey })
      const previous =
        queryClient.getQueryData<
          InfiniteData<ModReportPage, string | undefined>
        >(queryKey)
      const nextStatus: ReportStatus =
        vars.action === "dismiss" ? "dismissed" : "resolved"
      queryClient.setQueryData<
        InfiniteData<ModReportPage, string | undefined>
      >(queryKey, (current) =>
        status === "open"
          ? removeReportFromPages(current, vars.report.id)
          : updateReportInPages(current, vars.report.id, (entry) => ({
              ...entry,
              status: nextStatus,
              resolutionNote: vars.note,
              handledAt: new Date().toISOString(),
            }))
      )
      return { previous }
    },
    onSuccess: (_data, vars) => {
      setDecisionError(null)
      setDecisionDialog((prev) => ({ ...prev, open: false }))
      notify.success(
        vars.action === "dismiss"
          ? t("mod.reports.toasts.dismissed")
          : t("mod.reports.toasts.upheld")
      )
      void queryClient.invalidateQueries({ queryKey: ["mod", "reports"] })
    },
    onError: (error, _vars, context) => {
      if (error instanceof ModApiError && error.isNotFound) {
        setDecisionError(null)
        setDecisionDialog((prev) => ({ ...prev, open: false }))
        notify.info(t("mod.reports.toasts.reportRemoved"))
        return
      }

      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }

      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace("/dang-nhap?next=%2Fmod%2Fbao-cao")
        return
      }

      if (error instanceof ModApiError && error.isRateLimited) {
        notify.warning(error.message)
      }

      setDecisionError(
        error instanceof Error
          ? error
          : new Error(t("mod.errors.decideReport"))
      )
    },
  })

  const visibilityMutation = useMutation({
    mutationFn: async (vars: {
      commentId: string
      visible: boolean
      reason: string
    }) => {
      await setModCommentVisibility(vars.commentId, {
        visible: vars.visible,
        reason: vars.reason,
      })
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey })
      const previous =
        queryClient.getQueryData<
          InfiniteData<ModReportPage, string | undefined>
        >(queryKey)
      queryClient.setQueryData<
        InfiniteData<ModReportPage, string | undefined>
      >(queryKey, (current) =>
        updateCommentVisibilityInPages(current, vars.commentId, vars.visible)
      )
      return { previous }
    },
    onSuccess: (_data, vars) => {
      setVisibilityError(null)
      setVisibilityDialog((prev) => ({ ...prev, open: false }))
      notify.success(
        vars.visible
          ? t("mod.reports.toasts.commentShown")
          : t("mod.reports.toasts.commentHidden")
      )
      void queryClient.invalidateQueries({ queryKey: ["mod", "reports"] })
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }

      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace("/dang-nhap?next=%2Fmod%2Fbao-cao")
        return
      }

      if (error instanceof ModApiError && error.isRateLimited) {
        notify.warning(error.message)
      }

      setVisibilityError(
        error instanceof Error
          ? error
          : new Error(t("mod.errors.commentVisibility"))
      )
    },
  })

  const reports = React.useMemo(
    () => reportsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [reportsQuery.data]
  )

  const hasActiveFilters = status !== "open" || Boolean(targetType)
  const queryError = reportsQuery.error
  const isMfaBlocked =
    queryError instanceof ModApiError && queryError.isMfaRequired

  return (
    <section aria-labelledby="mod-reports-heading" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1
            id="mod-reports-heading"
            className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
          >
            {t("mod.reports.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("mod.reports.description")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={reportsQuery.isFetching}
          onClick={() => void reportsQuery.refetch()}
        >
          <RefreshCwIcon aria-hidden="true" className="size-4" />
          <span>{t("mod.reports.refresh")}</span>
        </Button>
      </div>

      <div className="grid gap-3 rounded-xl border border-border bg-card p-3.5 sm:grid-cols-2 sm:p-4 lg:flex lg:flex-wrap lg:items-end">
        <div className="space-y-1.5 sm:min-w-48">
          <Label htmlFor={statusSelectId} className="text-xs font-medium">
            {t("mod.reports.filterStatusLabel")}
          </Label>
          <Select
            value={status ?? ALL_VALUE}
            onValueChange={(value) => {
              setStatus(
                value === ALL_VALUE ? undefined : (value as ReportStatus)
              )
            }}
          >
            <SelectTrigger id={statusSelectId} className="min-h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>
                {t("mod.reportStatus.all")}
              </SelectItem>
              {reportStatusSchema.options.map((option) => (
                <SelectItem key={option} value={option}>
                  {getReportStatusLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 sm:min-w-48">
          <Label htmlFor={typeSelectId} className="text-xs font-medium">
            {t("mod.reports.filterTypeLabel")}
          </Label>
          <Select
            value={targetType ?? ALL_VALUE}
            onValueChange={(value) => {
              setTargetType(
                value === ALL_VALUE ? undefined : (value as TargetType)
              )
            }}
          >
            <SelectTrigger id={typeSelectId} className="min-h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>{t("mod.targets.all")}</SelectItem>
              {targetTypeSchema.options.map((option) => (
                <SelectItem key={option} value={option}>
                  {getTargetTypeLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-9 justify-self-start"
            onClick={() => {
              setStatus("open")
              setTargetType(undefined)
            }}
          >
            <RotateCcwIcon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.reports.clearFilters")}</span>
          </Button>
        ) : null}
      </div>

      {isMfaBlocked ? (
        <ModMfaState nextPath="/mod/bao-cao" />
      ) : reportsQuery.isLoading ? (
        <ModListSkeleton />
      ) : queryError ? (
        <ErrorState
          code={
            queryError instanceof ModApiError
              ? queryError.problem.code
              : "INTERNAL"
          }
          message={
            queryError instanceof Error
              ? queryError.message
              : t("mod.errors.loadReports")
          }
          requestId={
            queryError instanceof ModApiError
              ? queryError.problem.requestId
              : undefined
          }
          retryAfter={
            queryError instanceof ModApiError
              ? queryError.problem.retryAfter
              : undefined
          }
          onRetry={
            queryError instanceof ModApiError && queryError.isForbidden
              ? undefined
              : () => void reportsQuery.refetch()
          }
        />
      ) : reports.length === 0 ? (
        <EmptyState
          icon={<FlagIcon className="size-5" />}
          title={
            hasActiveFilters
              ? t("mod.reports.emptyFilteredTitle")
              : t("mod.reports.emptyTitle")
          }
          description={
            hasActiveFilters
              ? t("mod.reports.emptyFilteredDesc")
              : t("mod.reports.emptyDesc")
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatus("open")
                  setTargetType(undefined)
                }}
              >
                {t("mod.reports.clearFilters")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <p
            aria-live="polite"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("mod.reports.resultCount", {
              count: formatNumber(reports.length),
            })}
          </p>

          <div className="space-y-4">
            {reports.map((report) => (
              <ModReportCard
                key={report.id}
                report={report}
                isBusy={
                  (decisionMutation.isPending &&
                    decisionMutation.variables?.report.id === report.id) ||
                  (visibilityMutation.isPending &&
                    visibilityMutation.variables?.commentId === report.targetId)
                }
                onDismiss={(target) => {
                  setDecisionError(null)
                  setDecisionDialog({
                    open: true,
                    report: target,
                    action: "dismiss",
                  })
                }}
                onUphold={(target) => {
                  setDecisionError(null)
                  setDecisionDialog({
                    open: true,
                    report: target,
                    action: "uphold",
                  })
                }}
                onToggleCommentVisibility={(target, visible) => {
                  setVisibilityError(null)
                  setVisibilityDialog({
                    open: true,
                    report: target,
                    visible,
                  })
                }}
              />
            ))}
          </div>

          {reportsQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                loading={reportsQuery.isFetchingNextPage}
                onClick={() => void reportsQuery.fetchNextPage()}
              >
                {t("mod.reports.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <ModReportDecisionDialog
        open={decisionDialog.open}
        report={decisionDialog.report}
        action={decisionDialog.action}
        isSubmitting={decisionMutation.isPending}
        error={decisionError}
        onOpenChange={(open) => {
          setDecisionDialog((prev) => ({ ...prev, open }))
          if (!open) setDecisionError(null)
        }}
        onSubmit={(note) => {
          if (!decisionDialog.report) return
          decisionMutation.mutate({
            report: decisionDialog.report,
            action: decisionDialog.action,
            note,
          })
        }}
      />

      <ModCommentVisibilityDialog
        open={visibilityDialog.open}
        commentId={visibilityDialog.report?.targetId ?? null}
        visible={visibilityDialog.visible}
        isSubmitting={visibilityMutation.isPending}
        error={visibilityError}
        onOpenChange={(open) => {
          setVisibilityDialog((prev) => ({ ...prev, open }))
          if (!open) setVisibilityError(null)
        }}
        onSubmit={(reason) => {
          if (!visibilityDialog.report) return
          visibilityMutation.mutate({
            commentId: visibilityDialog.report.targetId,
            visible: visibilityDialog.visible,
            reason,
          })
        }}
      />
    </section>
  )
}
