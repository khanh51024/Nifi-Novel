"use client"

import * as React from "react"
import Link from "next/link"
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { BellIcon, CheckCheckIcon, SettingsIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { MeListSkeleton } from "@/features/library/me-skeletons"
import { getNotificationTypeLabel } from "@/features/notifications/notification-format"
import { NotificationItem } from "@/features/notifications/notification-item"
import {
  fetchNotificationsPage,
  markNotificationsRead,
  NotificationsApiError,
  shouldRetryNotificationQuery,
} from "@/features/notifications/notifications-api"
import { useUnreadCountStore } from "@/features/notifications/unread-count-store"
import {
  notificationTypeSchema,
  type NotificationPage,
  type NotificationType,
} from "@/lib/contracts/notifications"

const ALL_TYPES_VALUE = "all"

type NotificationFilterType = NotificationType | typeof ALL_TYPES_VALUE

export function NotificationsList() {
  const queryClient = useQueryClient()
  const unreadOnlyId = React.useId()
  const typeSelectId = React.useId()

  const unreadCount = useUnreadCountStore((state) => state.count)
  const setUnreadCount = useUnreadCountStore((state) => state.setCount)
  const decrementUnreadCount = useUnreadCountStore((state) => state.decrement)
  const refreshUnreadCount = useUnreadCountStore((state) => state.refresh)

  const [typeFilter, setTypeFilter] =
    React.useState<NotificationFilterType>(ALL_TYPES_VALUE)
  const [unreadOnly, setUnreadOnly] = React.useState(false)
  const [isMarkingAll, setIsMarkingAll] = React.useState(false)

  React.useEffect(() => {
    void refreshUnreadCount({ force: true })
  }, [refreshUnreadCount])

  const selectedType =
    typeFilter === ALL_TYPES_VALUE ? undefined : typeFilter

  const queryKey = React.useMemo(
    () => ["notifications", typeFilter, unreadOnly] as const,
    [typeFilter, unreadOnly]
  )

  const {
    data,
    isPending,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: shouldRetryNotificationQuery,
    queryFn: ({ pageParam, signal }) =>
      fetchNotificationsPage({
        type: selectedType,
        unreadOnly,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })

  const items = React.useMemo(() => {
    if (!data) return []
    return data.pages.flatMap((page) => page.items)
  }, [data])

  const hasVisibleUnread = items.some((item) => item.readAt === null)
  const hasFilters = typeFilter !== ALL_TYPES_VALUE || unreadOnly

  const handleMarkSingleRead = React.useCallback(
    async (id: number, options?: { navigating?: boolean }) => {
      const nowIso = new Date().toISOString()
      const previousCount = useUnreadCountStore.getState().count
      const previousQueries = queryClient.getQueriesData<
        InfiniteData<NotificationPage>
      >({ queryKey: ["notifications"] })

      // Optimistically update every cached notification list and the header bell count.
      decrementUnreadCount(1)
      for (const [key, cached] of previousQueries) {
        if (!cached) continue
        const isUnreadOnlyQuery = Array.isArray(key) && key[2] === true
        queryClient.setQueryData<InfiniteData<NotificationPage>>(key, {
          ...cached,
          pages: cached.pages.map((page) => ({
            ...page,
            items: isUnreadOnlyQuery
              ? page.items.filter((item) => item.id !== id)
              : page.items.map((item) =>
                  item.id === id && item.readAt === null
                    ? { ...item, readAt: nowIso }
                    : item
                ),
          })),
        })
      }

      try {
        await markNotificationsRead({ ids: [id] })
      } catch (err) {
        // When navigating away, never block the user; unread count resyncs on next refresh.
        if (options?.navigating) {
          return
        }
        for (const [key, cached] of previousQueries) {
          queryClient.setQueryData(key, cached)
        }
        if (previousCount !== null) {
          setUnreadCount(previousCount)
        }
        if (err instanceof NotificationsApiError) {
          notify.error(err.message, { id: `notif-read-${err.problem.status}` })
        } else {
          notify.error(t("notifications.errors.markRead"))
        }
      }
    },
    [decrementUnreadCount, queryClient, setUnreadCount]
  )

  const handleMarkAllRead = async () => {
    if (isMarkingAll) return
    setIsMarkingAll(true)

    const nowIso = new Date().toISOString()
    const previousCount = useUnreadCountStore.getState().count
    const previousQueries = queryClient.getQueriesData<
      InfiniteData<NotificationPage>
    >({ queryKey: ["notifications"] })

    setUnreadCount(0)
    for (const [key, cached] of previousQueries) {
      if (!cached) continue
      const isUnreadOnlyQuery = Array.isArray(key) && key[2] === true
      queryClient.setQueryData<InfiniteData<NotificationPage>>(key, {
        ...cached,
        pages: cached.pages.map((page) => ({
          ...page,
          items: isUnreadOnlyQuery
            ? []
            : page.items.map((item) =>
                item.readAt === null ? { ...item, readAt: nowIso } : item
              ),
        })),
      })
    }

    try {
      await markNotificationsRead({ all: true })
      notify.success(t("notifications.markAllReadSuccess"))
    } catch (err) {
      for (const [key, cached] of previousQueries) {
        queryClient.setQueryData(key, cached)
      }
      if (previousCount !== null) {
        setUnreadCount(previousCount)
      } else {
        void refreshUnreadCount({ force: true })
      }
      if (err instanceof NotificationsApiError) {
        notify.error(err.message, { id: `notif-read-all-${err.problem.status}` })
      } else {
        notify.error(t("notifications.errors.markRead"))
      }
    } finally {
      setIsMarkingAll(false)
    }
  }

  const problem =
    isError && error instanceof NotificationsApiError
      ? error.problem
      : undefined

  const canMarkAll =
    !isPending &&
    !isError &&
    ((unreadCount !== null && unreadCount > 0) || hasVisibleUnread)

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t("notifications.pageTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("notifications.pageDescription")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isMarkingAll}
            disabled={!canMarkAll}
            onClick={() => void handleMarkAllRead()}
            className="min-h-9"
          >
            <CheckCheckIcon aria-hidden="true" className="size-4" />
            <span>{t("notifications.markAllReadButton")}</span>
          </Button>

          <Button asChild variant="ghost" size="sm" className="min-h-9">
            <Link href="/me/cai-dat/thong-bao">
              <SettingsIcon aria-hidden="true" className="size-4" />
              <span>{t("notifications.settingsLink")}</span>
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <Label
            htmlFor={typeSelectId}
            className="text-xs font-medium text-muted-foreground"
          >
            {t("notifications.filterTypeLabel")}
          </Label>
          <Select
            value={typeFilter}
            onValueChange={(value) => {
              if (
                value === ALL_TYPES_VALUE ||
                notificationTypeSchema.safeParse(value).success
              ) {
                setTypeFilter(value as NotificationFilterType)
              }
            }}
          >
            <SelectTrigger
              id={typeSelectId}
              className="min-h-9 w-full sm:w-56"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TYPES_VALUE}>
                {t("notifications.filterAllTypes")}
              </SelectItem>
              {notificationTypeSchema.options.map((typeOption) => (
                <SelectItem key={typeOption} value={typeOption}>
                  {getNotificationTypeLabel(typeOption)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2.5">
          <Switch
            id={unreadOnlyId}
            checked={unreadOnly}
            onCheckedChange={setUnreadOnly}
          />
          <Label htmlFor={unreadOnlyId} className="cursor-pointer text-sm">
            {t("notifications.unreadOnlyToggle")}
          </Label>
        </div>
      </div>

      {isPending ? (
        <div
          role="status"
          aria-live="polite"
          aria-label={t("notifications.loadingList")}
        >
          <MeListSkeleton />
        </div>
      ) : isError ? (
        <ErrorState
          code={problem?.code ?? "INTERNAL"}
          title={t("notifications.errorTitle")}
          message={error instanceof Error ? error.message : undefined}
          requestId={problem?.requestId}
          retryAfter={problem?.retryAfter}
          onRetry={() => {
            void refetch()
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BellIcon className="size-5" />}
          title={
            hasFilters
              ? t("notifications.emptyFilteredTitle")
              : t("notifications.emptyTitle")
          }
          description={
            hasFilters
              ? t("notifications.emptyFilteredDesc")
              : t("notifications.emptyDesc")
          }
          action={
            hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setTypeFilter(ALL_TYPES_VALUE)
                  setUnreadOnly(false)
                }}
              >
                {t("notifications.clearFiltersButton")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <section
            aria-label={t("notifications.listAria")}
            className="space-y-2.5"
          >
            {items.map((item) => (
              <NotificationItem
                key={item.id}
                notification={item}
                onMarkRead={handleMarkSingleRead}
              />
            ))}
          </section>

          {hasNextPage ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={isFetchingNextPage}
                onClick={() => {
                  void fetchNextPage()
                }}
                className="min-h-9"
              >
                {t("notifications.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
