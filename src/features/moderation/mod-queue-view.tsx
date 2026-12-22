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
import { InboxIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react"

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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  decideModQueueItem,
  fetchModQueue,
  ModApiError,
  shouldRetryModQuery,
} from "@/features/moderation/mod-api"
import {
  getQueueSourceLabel,
  getQueueStatusLabel,
  getTargetTypeLabel,
} from "@/features/moderation/mod-format"
import { ModMfaState } from "@/features/moderation/mod-guard"
import { ModQueueCard } from "@/features/moderation/mod-queue-card"
import { ModQueueDecisionDialog } from "@/features/moderation/mod-queue-decision-dialog"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import { targetTypeSchema, type TargetType } from "@/lib/contracts/community"
import {
  queueSourceSchema,
  queueStatusSchema,
  type QueueItem,
  type QueuePage,
  type QueueSource,
  type QueueStatus,
} from "@/lib/contracts/moderation"

const ALL_VALUE = "__all__"

function removeItemFromPages(
  data: InfiniteData<QueuePage, string | undefined> | undefined,
  queueId: string
): InfiniteData<QueuePage, string | undefined> | undefined {
  if (!data) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((entry) => entry.id !== queueId),
    })),
  }
}

export function ModQueueView() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const typeSelectId = React.useId()
  const sourceSelectId = React.useId()

  const [status, setStatus] = React.useState<QueueStatus>("pending")
  const [targetType, setTargetType] = React.useState<TargetType | undefined>(
    undefined
  )
  const [source, setSource] = React.useState<QueueSource | undefined>(undefined)
  const [conflictById, setConflictById] = React.useState<
    Record<string, string>
  >({})

  const [dialogState, setDialogState] = React.useState<{
    open: boolean
    item: QueueItem | null
    approve: boolean
    capturedHash: string | null
  }>({
    open: false,
    item: null,
    approve: true,
    capturedHash: null,
  })
  const [dialogError, setDialogError] = React.useState<
    ModApiError | Error | null
  >(null)

  const queryKey = React.useMemo(
    () =>
      [
        "mod",
        "queue",
        { status, type: targetType ?? null, source: source ?? null },
      ] as const,
    [status, targetType, source]
  )

  const queueQuery = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchModQueue({
        status,
        type: targetType,
        source,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: shouldRetryModQuery,
  })

  React.useEffect(() => {
    if (
      queueQuery.error instanceof ModApiError &&
      queueQuery.error.isUnauthenticated
    ) {
      router.replace("/dang-nhap?next=%2Fmod")
    }
  }, [queueQuery.error, router])

  const decisionMutation = useMutation({
    mutationFn: async (vars: {
      item: QueueItem
      approve: boolean
      reason: string | null
      contentHash: string
    }) => {
      await decideModQueueItem(vars.item.id, {
        approve: vars.approve,
        reason: vars.reason,
        contentHash: vars.contentHash,
      })
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey })
      const previous =
        queryClient.getQueryData<InfiniteData<QueuePage, string | undefined>>(
          queryKey
        )
      queryClient.setQueryData<InfiniteData<QueuePage, string | undefined>>(
        queryKey,
        (current) => removeItemFromPages(current, vars.item.id)
      )
      return { previous }
    },
    onSuccess: (_data, vars) => {
      setConflictById((prev) => {
        if (!(vars.item.id in prev)) return prev
        const next = { ...prev }
        delete next[vars.item.id]
        return next
      })
      setDialogError(null)
      setDialogState((prev) => ({ ...prev, open: false }))
      notify.success(
        vars.approve
          ? t("mod.queue.toasts.approved")
          : t("mod.queue.toasts.rejected")
      )
      void queryClient.invalidateQueries({ queryKey: ["mod", "queue"] })
    },
    onError: (error, vars, context) => {
      if (error instanceof ModApiError && error.isNotFound) {
        // Keep the missing item removed from the list.
        setDialogError(null)
        setDialogState((prev) => ({ ...prev, open: false }))
        notify.info(t("mod.queue.toasts.itemRemoved"))
        return
      }

      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }

      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace("/dang-nhap?next=%2Fmod")
        return
      }

      if (error instanceof ModApiError && error.isConflict) {
        setConflictById((prev) => ({
          ...prev,
          [vars.item.id]: error.message || t("mod.queue.conflictBanner"),
        }))
        setDialogError(null)
        setDialogState((prev) => ({ ...prev, open: false }))
        notify.warning(error.message || t("mod.queue.conflictBanner"))
        return
      }

      if (error instanceof ModApiError && error.isRateLimited) {
        notify.warning(error.message)
      }

      setDialogError(
        error instanceof Error ? error : new Error(t("mod.errors.decideQueue"))
      )
    },
  })

  const items = React.useMemo(
    () => queueQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [queueQuery.data]
  )

  const hasActiveFilters = Boolean(targetType || source)

  const handleOpenDecision = (item: QueueItem, approve: boolean) => {
    setDialogError(null)
    setDialogState({
      open: true,
      item,
      approve,
      capturedHash: item.contentHash,
    })
  }

  const handleReloadConflict = async (itemId: string) => {
    setConflictById((prev) => {
      const next = { ...prev }
      delete next[itemId]
      return next
    })
    await queueQuery.refetch()
  }

  const queryError = queueQuery.error
  const isMfaBlocked =
    queryError instanceof ModApiError && queryError.isMfaRequired

  return (
    <section aria-labelledby="mod-queue-heading" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1
            id="mod-queue-heading"
            className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
          >
            {t("mod.queue.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("mod.queue.description")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={queueQuery.isFetching}
          onClick={() => {
            setConflictById({})
            void queueQuery.refetch()
          }}
        >
          <RefreshCwIcon aria-hidden="true" className="size-4" />
          <span>{t("mod.queue.refresh")}</span>
        </Button>
      </div>

      <Tabs
        value={status}
        onValueChange={(value) => {
          const parsed = queueStatusSchema.safeParse(value)
          if (parsed.success) {
            setStatus(parsed.data)
            setConflictById({})
          }
        }}
        className="space-y-5"
      >
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:p-4">
          <TabsList
            aria-label={t("mod.queue.statusTabsAria")}
            className="w-full justify-start overflow-x-auto sm:w-auto"
          >
            {queueStatusSchema.options.map((option) => (
              <TabsTrigger key={option} value={option} className="min-h-9">
                {getQueueStatusLabel(option)}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
            <div className="space-y-1.5 sm:min-w-48">
              <Label htmlFor={typeSelectId} className="text-xs font-medium">
                {t("mod.queue.filterTypeLabel")}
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
                  <SelectItem value={ALL_VALUE}>
                    {t("mod.targets.all")}
                  </SelectItem>
                  {targetTypeSchema.options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {getTargetTypeLabel(option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:min-w-48">
              <Label htmlFor={sourceSelectId} className="text-xs font-medium">
                {t("mod.queue.filterSourceLabel")}
              </Label>
              <Select
                value={source ?? ALL_VALUE}
                onValueChange={(value) => {
                  setSource(
                    value === ALL_VALUE ? undefined : (value as QueueSource)
                  )
                }}
              >
                <SelectTrigger id={sourceSelectId} className="min-h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>
                    {t("mod.sources.all")}
                  </SelectItem>
                  {queueSourceSchema.options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {getQueueSourceLabel(option)}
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
                  setTargetType(undefined)
                  setSource(undefined)
                }}
              >
                <RotateCcwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("mod.queue.clearFilters")}</span>
              </Button>
            ) : null}
          </div>
        </div>

        <TabsContent value={status} className="mt-0 space-y-4">
          {isMfaBlocked ? (
            <ModMfaState nextPath="/mod" />
          ) : queueQuery.isLoading ? (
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
                  : t("mod.errors.loadQueue")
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
                  : () => void queueQuery.refetch()
              }
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<InboxIcon className="size-5" />}
              title={
                hasActiveFilters
                  ? t("mod.queue.emptyFilteredTitle")
                  : t("mod.queue.emptyTitle")
              }
              description={
                hasActiveFilters
                  ? t("mod.queue.emptyFilteredDesc")
                  : t("mod.queue.emptyDesc")
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTargetType(undefined)
                      setSource(undefined)
                    }}
                  >
                    {t("mod.queue.clearFilters")}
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
                {t("mod.queue.resultCount", {
                  count: formatNumber(items.length),
                })}
              </p>

              <div className="space-y-4">
                {items.map((item) => (
                  <ModQueueCard
                    key={item.id}
                    item={item}
                    conflictMessage={conflictById[item.id]}
                    isBusy={
                      decisionMutation.isPending &&
                      decisionMutation.variables?.item.id === item.id
                    }
                    onApprove={(targetItem) =>
                      handleOpenDecision(targetItem, true)
                    }
                    onReject={(targetItem) =>
                      handleOpenDecision(targetItem, false)
                    }
                    onReloadConflict={(id) => void handleReloadConflict(id)}
                  />
                ))}
              </div>

              {queueQuery.hasNextPage ? (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    loading={queueQuery.isFetchingNextPage}
                    onClick={() => void queueQuery.fetchNextPage()}
                  >
                    {t("mod.queue.loadMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ModQueueDecisionDialog
        open={dialogState.open}
        item={dialogState.item}
        approve={dialogState.approve}
        isSubmitting={decisionMutation.isPending}
        error={dialogError}
        onOpenChange={(open) => {
          setDialogState((prev) => ({ ...prev, open }))
          if (!open) setDialogError(null)
        }}
        onSubmit={(reason) => {
          if (!dialogState.item || !dialogState.capturedHash) return
          decisionMutation.mutate({
            item: dialogState.item,
            approve: dialogState.approve,
            reason,
            contentHash: dialogState.capturedHash,
          })
        }}
      />
    </section>
  )
}
