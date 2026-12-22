"use client"

import "@/components/i18n/register-admin"
import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CheckIcon,
  ExternalLinkIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  StarIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { SearchInput } from "@/components/common/search-input"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  AdminApiError,
  fetchFeaturedNovels,
  setAdminNovelFeatured,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import {
  getDefaultVietnamDate,
  vietnamDateEndOfDayToIsoUtc,
} from "@/features/admin/shared/admin-datetime"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { searchModNovels } from "@/features/moderation/mod-api"
import { formatModDate } from "@/features/moderation/mod-format"
import type { NovelCard } from "@/lib/contracts/catalog"

const NEXT_PATH = "/admin/thong-bao"

export function AdminFeaturedNovels() {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [searchInput, setSearchInput] = React.useState("")
  const [submittedQuery, setSubmittedQuery] = React.useState("")
  const [selectedNovel, setSelectedNovel] = React.useState<NovelCard | null>(
    null
  )
  const [untilDate, setUntilDate] = React.useState(() =>
    getDefaultVietnamDate(7)
  )
  const [pinValidationError, setPinValidationError] = React.useState<
    string | null
  >(null)
  const [actionAlert, setActionAlert] = React.useState<
    AdminApiError | Error | null
  >(null)
  const [unpinTarget, setUnpinTarget] = React.useState<NovelCard | null>(null)
  const [sessionUntilByNovel, setSessionUntilByNovel] = React.useState<
    Record<string, string>
  >({})

  const featuredQueryKey = React.useMemo(
    () => ["admin", "featured-novels"] as const,
    []
  )

  const featuredQuery = useQuery({
    queryKey: featuredQueryKey,
    queryFn: ({ signal }) => fetchFeaturedNovels(signal),
    retry: shouldRetryAdminQuery,
  })

  const searchQuery = useQuery({
    queryKey: ["admin", "novel-search", submittedQuery] as const,
    queryFn: ({ signal }) =>
      searchModNovels({ q: submittedQuery, limit: 8, signal }),
    enabled: submittedQuery.length >= 2,
    retry: false,
  })

  const pinMutation = useMutation({
    mutationFn: ({ novel, until }: { novel: NovelCard; until: string }) =>
      setAdminNovelFeatured(novel.id, { until }),
    onSuccess: (_data, variables) => {
      setActionAlert(null)
      setPinValidationError(null)
      setSessionUntilByNovel((prev) => ({
        ...prev,
        [variables.novel.id]: variables.until,
      }))
      setSelectedNovel(null)
      notify.success(
        t("admin.featured.toasts.pinned", { title: variables.novel.title })
      )
      void queryClient.invalidateQueries({ queryKey: featuredQueryKey })
    },
    onError: (error) => {
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.updateFeatured"))
      setActionAlert(err)
      notify.error(err.message)
    },
  })

  const unpinMutation = useMutation({
    mutationFn: (novel: NovelCard) =>
      setAdminNovelFeatured(novel.id, { until: null }),
    onSuccess: (_data, novel) => {
      setUnpinTarget(null)
      setActionAlert(null)
      setSessionUntilByNovel((prev) => {
        const next = { ...prev }
        delete next[novel.id]
        return next
      })
      notify.success(
        t("admin.featured.toasts.unpinned", { title: novel.title })
      )
      void queryClient.invalidateQueries({ queryKey: featuredQueryKey })
    },
    onError: (error) => {
      setUnpinTarget(null)
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.updateFeatured"))
      setActionAlert(err)
      notify.error(err.message)
    },
  })

  const featuredNovels = React.useMemo(
    () => featuredQuery.data ?? [],
    [featuredQuery.data]
  )
  const featuredIdSet = React.useMemo(
    () => new Set(featuredNovels.map((novel) => novel.id)),
    [featuredNovels]
  )
  const searchResults = searchQuery.data ?? []
  const isActionMfa =
    actionAlert instanceof AdminApiError && actionAlert.isMfaRequired

  const handlePinSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pinMutation.isPending) return

    if (!selectedNovel) {
      setPinValidationError(t("admin.featured.selectNovelFirst"))
      return
    }

    const untilIso = vietnamDateEndOfDayToIsoUtc(untilDate)
    if (!untilIso) {
      setPinValidationError(t("admin.featured.untilDateRequired"))
      return
    }
    if (Date.parse(untilIso) <= Date.now()) {
      setPinValidationError(t("admin.featured.untilDatePast"))
      return
    }

    setPinValidationError(null)
    pinMutation.mutate({ novel: selectedNovel, until: untilIso })
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-lg">
            <StarIcon aria-hidden="true" className="size-4 text-primary" />
            <span>{t("admin.featured.sectionTitle")}</span>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("admin.featured.sectionDescription")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9 w-fit"
          disabled={featuredQuery.isFetching}
          onClick={() => void featuredQuery.refetch()}
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={cn(
              "size-3.5",
              featuredQuery.isFetching && "animate-spin"
            )}
          />
          <span>{t("admin.announcements.refresh")}</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-6">
        {actionAlert ? (
          <InlineAlert
            variant={isActionMfa ? "warning" : "error"}
            description={actionAlert.message}
            dismissible
            onDismiss={() => setActionAlert(null)}
            action={
              isActionMfa ? (
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/xac-minh-mfa?next=${encodeURIComponent(NEXT_PATH)}`}
                    prefetch={false}
                  >
                    <ShieldAlertIcon
                      aria-hidden="true"
                      className="size-3.5"
                    />
                    <span>{t("admin.layout.mfaCta")}</span>
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : null}

        {/* Current featured list */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.featured.currentListTitle", {
              count: formatNumber(featuredNovels.length),
            })}
          </h2>

          {featuredQuery.isLoading ? (
            <AdminListSkeleton count={2} />
          ) : featuredQuery.isError ? (
            <ErrorState
              code={
                featuredQuery.error instanceof AdminApiError
                  ? featuredQuery.error.problem.code
                  : "INTERNAL"
              }
              message={
                featuredQuery.error instanceof Error
                  ? featuredQuery.error.message
                  : t("admin.errors.loadFeatured")
              }
              requestId={
                featuredQuery.error instanceof AdminApiError
                  ? featuredQuery.error.problem.requestId
                  : undefined
              }
              retryAfter={
                featuredQuery.error instanceof AdminApiError
                  ? featuredQuery.error.problem.retryAfter
                  : undefined
              }
              onRetry={() => void featuredQuery.refetch()}
            />
          ) : featuredNovels.length === 0 ? (
            <EmptyState
              icon={<StarIcon className="size-5" />}
              title={t("admin.featured.emptyTitle")}
              description={t("admin.featured.emptyDesc")}
            />
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {featuredNovels.map((novel) => {
                const pinnedUntil = sessionUntilByNovel[novel.id]
                return (
                  <article
                    key={novel.id}
                    data-testid={`admin-featured-item-${novel.id}`}
                    className="flex flex-col gap-3 bg-background/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {novel.title}
                        </p>
                        {novel.isMature ? (
                          <Badge variant="destructive" className="h-5 text-[11px]">
                            18+
                          </Badge>
                        ) : null}
                      </div>
                      {novel.titleOriginal ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {novel.titleOriginal}
                        </p>
                      ) : null}
                      {pinnedUntil ? (
                        <p className="text-xs font-medium text-primary">
                          {t("admin.featured.untilLabel", {
                            date: formatModDate(pinnedUntil),
                          })}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="min-h-9"
                      >
                        <Link href={`/truyen/${novel.slug}`}>
                          <span>{t("admin.featured.openNovelLink")}</span>
                          <ExternalLinkIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </Link>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9"
                        disabled={unpinMutation.isPending}
                        aria-label={t("admin.featured.unpinButtonAria", {
                          title: novel.title,
                        })}
                        onClick={() => setUnpinTarget(novel)}
                      >
                        <PinOffIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("admin.featured.unpinButton")}</span>
                      </Button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>

        {/* Pin new featured novel */}
        <form
          onSubmit={handlePinSubmit}
          className="space-y-4 rounded-xl border border-border bg-muted/25 p-4"
          noValidate
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              {t("admin.featured.pinSectionTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("admin.featured.searchHint")}
            </p>
          </div>

          <SearchInput
            id="admin-featured-novel-search"
            value={searchInput}
            onValueChange={setSearchInput}
            onSearch={(query) => setSubmittedQuery(query)}
            debounceMs={300}
            minChars={2}
            label={t("admin.featured.searchLabel")}
            placeholder={t("admin.featured.searchPlaceholder")}
          />

          {submittedQuery.length >= 2 ? (
            <div className="space-y-2">
              {searchQuery.isFetching ? (
                <p
                  aria-live="polite"
                  className="text-xs text-muted-foreground"
                >
                  {t("admin.featured.searching")}
                </p>
              ) : searchQuery.isError ? (
                <InlineAlert
                  variant="error"
                  description={
                    searchQuery.error instanceof Error
                      ? searchQuery.error.message
                      : t("mod.errors.searchNovels")
                  }
                />
              ) : searchResults.length === 0 ? (
                <p
                  aria-live="polite"
                  className="text-xs text-muted-foreground"
                >
                  {t("admin.featured.searchEmpty")}
                </p>
              ) : (
                <div className="space-y-2">
                  <p
                    aria-live="polite"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    {t("admin.featured.searchCount", {
                      count: formatNumber(searchResults.length),
                    })}
                  </p>
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                    {searchResults.map((novel) => {
                      const isSelected = selectedNovel?.id === novel.id
                      const isAlreadyFeatured = featuredIdSet.has(novel.id)
                      return (
                        <li
                          key={novel.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-medium text-foreground">
                                {novel.title}
                              </p>
                              {isAlreadyFeatured ? (
                                <Badge variant="secondary" className="h-5 text-[11px]">
                                  {t("admin.featured.alreadyFeaturedBadge")}
                                </Badge>
                              ) : null}
                            </div>
                            {novel.titleOriginal ? (
                              <p className="truncate text-xs text-muted-foreground">
                                {novel.titleOriginal}
                              </p>
                            ) : null}
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            variant={isSelected ? "secondary" : "outline"}
                            className="min-h-9"
                            onClick={() => {
                              setSelectedNovel(novel)
                              if (pinValidationError) {
                                setPinValidationError(null)
                              }
                            }}
                          >
                            {isSelected ? (
                              <>
                                <CheckIcon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>{t("admin.featured.selectedBadge")}</span>
                              </>
                            ) : (
                              <span>{t("admin.featured.selectButton")}</span>
                            )}
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </div>
          ) : null}

          {selectedNovel ? (
            <div
              data-testid="admin-featured-selected-novel"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm"
            >
              <span className="font-medium text-foreground">
                {t("admin.featured.selectedNovelLabel", {
                  title: selectedNovel.title,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-9"
                onClick={() => setSelectedNovel(null)}
              >
                <XIcon aria-hidden="true" className="size-3.5" />
                <span>{t("admin.featured.clearSelected")}</span>
              </Button>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <FormField
              label={t("admin.featured.untilDateLabel")}
              hint={t("admin.featured.untilDateHint")}
              error={pinValidationError ?? undefined}
              required
              className="flex-1"
            >
              <Input
                type="date"
                value={untilDate}
                onChange={(event) => {
                  setUntilDate(event.target.value)
                  if (pinValidationError) setPinValidationError(null)
                }}
                disabled={pinMutation.isPending}
                className="min-h-9 bg-background sm:max-w-56"
              />
            </FormField>

            <Button
              type="submit"
              variant="primary"
              className="min-h-9 shrink-0"
              loading={pinMutation.isPending}
            >
              <PinIcon aria-hidden="true" className="size-4" />
              <span>{t("admin.featured.pinButton")}</span>
            </Button>
          </div>
        </form>
      </CardContent>

      <ConfirmDialog
        open={Boolean(unpinTarget)}
        onOpenChange={(open) => {
          if (!open && !unpinMutation.isPending) {
            setUnpinTarget(null)
          }
        }}
        title={
          unpinTarget
            ? t("admin.featured.unpinDialog.title", {
                title: unpinTarget.title,
              })
            : ""
        }
        description={
          unpinTarget
            ? t("admin.featured.unpinDialog.description", {
                title: unpinTarget.title,
              })
            : ""
        }
        confirmLabel={t("admin.featured.unpinDialog.confirm")}
        destructive
        loading={unpinMutation.isPending}
        onConfirm={() => {
          if (!unpinTarget) return
          unpinMutation.mutate(unpinTarget)
        }}
      />
    </Card>
  )
}
