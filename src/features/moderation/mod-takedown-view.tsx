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
import { RefreshCwIcon, RotateCcwIcon, ScaleIcon } from "lucide-react"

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
  decideModTakedown,
  fetchModTakedowns,
  ModApiError,
  shouldRetryModQuery,
} from "@/features/moderation/mod-api"
import { ModMfaState } from "@/features/moderation/mod-guard"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import {
  ModTakedownCard,
  type ModTakedownDecisionPayload,
} from "@/features/moderation/mod-takedown-card"
import {
  reportStatusSchema,
  type ReportStatus,
} from "@/lib/contracts/moderation"
import type { ModTakedown, ModTakedownPage } from "@/lib/contracts/takedown"

const ALL_VALUE = "__all__"

function getFilterStatusLabel(status: ReportStatus): string {
  if (status === "open") return t("mod.takedown.statusOpen")
  if (status === "resolved") return t("mod.takedown.statusResolved")
  return t("mod.takedown.statusDismissed")
}

function removeTakedownFromPages(
  data: InfiniteData<ModTakedownPage, string | undefined> | undefined,
  takedownId: string
): InfiniteData<ModTakedownPage, string | undefined> | undefined {
  if (!data) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((entry) => entry.id !== takedownId),
    })),
  }
}

function updateTakedownInPages(
  data: InfiniteData<ModTakedownPage, string | undefined> | undefined,
  takedownId: string,
  updater: (entry: ModTakedown) => ModTakedown
): InfiniteData<ModTakedownPage, string | undefined> | undefined {
  if (!data) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((entry) =>
        entry.id === takedownId ? updater(entry) : entry
      ),
    })),
  }
}

export function ModTakedownView() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const statusSelectId = React.useId()

  const [status, setStatus] = React.useState<ReportStatus | undefined>("open")
  const [errorById, setErrorById] = React.useState<
    Record<string, ModApiError | Error>
  >({})

  const queryKey = React.useMemo(
    () => ["mod", "takedowns", { status: status ?? null }] as const,
    [status]
  )

  const takedownsQuery = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchModTakedowns({
        status,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: shouldRetryModQuery,
  })

  React.useEffect(() => {
    if (
      takedownsQuery.error instanceof ModApiError &&
      takedownsQuery.error.isUnauthenticated
    ) {
      router.replace("/dang-nhap?next=%2Fmod%2Fban-quyen")
    }
  }, [takedownsQuery.error, router])

  const clearCardError = React.useCallback((id: string) => {
    setErrorById((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }, [])

  const decisionMutation = useMutation({
    mutationFn: async (vars: ModTakedownDecisionPayload) => {
      await decideModTakedown(vars.item.id, {
        remove: vars.remove,
        note: vars.note,
        novelId: vars.novelId,
      })
    },
    onMutate: async (vars) => {
      clearCardError(vars.item.id)
      await queryClient.cancelQueries({ queryKey })
    },
    onSuccess: (_data, vars) => {
      clearCardError(vars.item.id)
      const nextStatus: ReportStatus = vars.remove ? "resolved" : "dismissed"
      queryClient.setQueryData<
        InfiniteData<ModTakedownPage, string | undefined>
      >(queryKey, (current) =>
        status === "open"
          ? removeTakedownFromPages(current, vars.item.id)
          : updateTakedownInPages(current, vars.item.id, (entry) => ({
              ...entry,
              status: nextStatus,
              note: vars.note,
              handledAt: new Date().toISOString(),
            }))
      )
      notify.success(
        vars.remove
          ? t("mod.takedown.toasts.removed")
          : t("mod.takedown.toasts.dismissed")
      )
      void queryClient.invalidateQueries({ queryKey: ["mod", "takedowns"] })
    },
    onError: (error, vars) => {
      if (error instanceof ModApiError && error.isNotFound) {
        clearCardError(vars.item.id)
        queryClient.setQueryData<
          InfiniteData<ModTakedownPage, string | undefined>
        >(queryKey, (current) => removeTakedownFromPages(current, vars.item.id))
        notify.info(t("mod.takedown.toasts.itemRemoved"))
        return
      }

      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace("/dang-nhap?next=%2Fmod%2Fban-quyen")
        return
      }

      if (
        error instanceof ModApiError &&
        (error.isRateLimited || error.isConflict)
      ) {
        notify.warning(error.message)
      }

      setErrorById((prev) => ({
        ...prev,
        [vars.item.id]:
          error instanceof Error
            ? error
            : new Error(t("mod.errors.decideTakedown")),
      }))
    },
  })

  const items = React.useMemo(
    () => takedownsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [takedownsQuery.data]
  )

  const hasActiveFilters = status !== "open"
  const queryError = takedownsQuery.error
  const isMfaBlocked =
    queryError instanceof ModApiError && queryError.isMfaRequired

  return (
    <section aria-labelledby="mod-takedown-heading" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1
            id="mod-takedown-heading"
            className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
          >
            {t("mod.takedown.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("mod.takedown.description")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={takedownsQuery.isFetching}
          onClick={() => {
            setErrorById({})
            void takedownsQuery.refetch()
          }}
        >
          <RefreshCwIcon aria-hidden="true" className="size-4" />
          <span>{t("mod.takedown.refresh")}</span>
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:flex-row sm:flex-wrap sm:items-end sm:p-4">
        <div className="space-y-1.5 sm:min-w-52">
          <Label htmlFor={statusSelectId} className="text-xs font-medium">
            {t("mod.takedown.filterStatusLabel")}
          </Label>
          <Select
            value={status ?? ALL_VALUE}
            onValueChange={(value) => {
              setErrorById({})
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
                  {getFilterStatusLabel(option)}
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
            className="min-h-9 self-start sm:self-end"
            onClick={() => {
              setErrorById({})
              setStatus("open")
            }}
          >
            <RotateCcwIcon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.takedown.clearFilters")}</span>
          </Button>
        ) : null}
      </div>

      {isMfaBlocked ? (
        <ModMfaState nextPath="/mod/ban-quyen" />
      ) : takedownsQuery.isLoading ? (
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
              : t("mod.errors.loadTakedowns")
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
              : () => void takedownsQuery.refetch()
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ScaleIcon className="size-5" />}
          title={
            hasActiveFilters
              ? t("mod.takedown.emptyFilteredTitle")
              : t("mod.takedown.emptyTitle")
          }
          description={
            hasActiveFilters
              ? t("mod.takedown.emptyFilteredDesc")
              : t("mod.takedown.emptyDesc")
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setErrorById({})
                  setStatus("open")
                }}
              >
                {t("mod.takedown.clearFilters")}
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
            {t("mod.takedown.resultCount", {
              count: formatNumber(items.length),
            })}
          </p>

          <div className="space-y-4">
            {items.map((item) => (
              <ModTakedownCard
                key={item.id}
                item={item}
                isBusy={
                  decisionMutation.isPending &&
                  decisionMutation.variables?.item.id === item.id
                }
                actionError={errorById[item.id] ?? null}
                onClearError={() => clearCardError(item.id)}
                onDecide={(payload) => decisionMutation.mutate(payload)}
              />
            ))}
          </div>

          {takedownsQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                loading={takedownsQuery.isFetchingNextPage}
                onClick={() => void takedownsQuery.fetchNextPage()}
              >
                {t("mod.takedown.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
