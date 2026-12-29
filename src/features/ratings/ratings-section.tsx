"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { LogInIcon, StarIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { CommentSkeleton } from "@/components/common/skeletons"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { MyRatingCard } from "@/features/ratings/my-rating-card"
import { RatingForm } from "@/features/ratings/rating-form"
import { RatingItem } from "@/features/ratings/rating-item"
import {
  fetchRatingsPage,
  shouldRetryRatingQuery,
} from "@/features/ratings/ratings-api"
import {
  applyMyRating,
  type RatingSummary,
} from "@/features/ratings/rating-summary"
import { StarRatingDisplay } from "@/features/ratings/star-rating"
import { CommunityApiError } from "@/features/reports/problem"
import type { Rating, RatingPage } from "@/lib/contracts/rating"

export function RatingsListSkeleton({
  animated = true,
}: {
  animated?: boolean
}) {
  return (
    <div aria-hidden="true" className="space-y-3">
      <CommentSkeleton animated={animated} />
      <CommentSkeleton animated={animated} />
    </div>
  )
}

export interface RatingsSectionProps {
  novelSlug: string
  ratingAvg: number | null
  ratingCount: number
  isAuthenticated: boolean
  isNovelAuthor: boolean
  returnTo: string
}

export function RatingsSection({
  novelSlug,
  ratingAvg: serverAvg,
  ratingCount: serverCount,
  isAuthenticated,
  isNovelAuthor,
  returnTo,
}: RatingsSectionProps) {
  const headingId = React.useId()
  const sectionRef = React.useRef<HTMLElement>(null)
  const router = useRouter()
  const queryClient = useQueryClient()

  const [shouldLoad, setShouldLoad] = React.useState(false)

  React.useEffect(() => {
    if (shouldLoad) return

    const hasRatingsHash = () => window.location.hash.startsWith("#ratings")
    if (hasRatingsHash() || typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setShouldLoad(true), 0)
      return () => window.clearTimeout(timer)
    }

    const element = sectionRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true)
          observer.disconnect()
        }
      },
      {
        rootMargin: "0px",
        threshold: 0.25,
      }
    )
    observer.observe(element)

    const handleHashChange = () => {
      if (hasRatingsHash()) {
        setShouldLoad(true)
        observer.disconnect()
      }
    }
    window.addEventListener("hashchange", handleHashChange)

    return () => {
      observer.disconnect()
      window.removeEventListener("hashchange", handleHashChange)
    }
  }, [shouldLoad])

  const queryKey = React.useMemo(
    () => ["novel-ratings", novelSlug] as const,
    [novelSlug]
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
    enabled: shouldLoad,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: shouldRetryRatingQuery,
    queryFn: ({ pageParam, signal }) =>
      fetchRatingsPage({
        slug: novelSlug,
        cursor: pageParam,
        limit: 10,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })

  const mine: Rating | null = data?.pages[0]?.mine ?? null

  // router.refresh() đôi khi nhận dữ liệu mới mà không vẽ lại (vercel/next.js#99026),
  // nên tự cập nhật tổng hợp; bỏ bản này ngay khi số liệu từ máy chủ đổi.
  const [localSummary, setLocalSummary] = React.useState<
    (RatingSummary & { serverAvg: number | null; serverCount: number }) | null
  >(null)
  const { avg: ratingAvg, count: ratingCount } =
    localSummary?.serverAvg === serverAvg &&
    localSummary.serverCount === serverCount
      ? localSummary
      : { avg: serverAvg, count: serverCount }
  const updateSummary = React.useCallback(
    (next: Rating | null) =>
      setLocalSummary({
        ...applyMyRating({ avg: ratingAvg, count: ratingCount }, mine, next),
        serverAvg,
        serverCount,
      }),
    [mine, ratingAvg, ratingCount, serverAvg, serverCount]
  )

  const publicRatings = React.useMemo(() => {
    if (!data) return []
    const seen = new Set<string>()
    const result: Rating[] = []
    for (const page of data.pages) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
        if (item.moderationStatus !== "approved") continue
        if (isAuthenticated && mine && (item.isMine || item.id === mine.id)) {
          continue
        }
        result.push(item)
      }
    }
    return result
  }, [data, isAuthenticated, mine])

  const handleRatingSaved = React.useCallback(
    (saved: Rating) => {
      updateSummary(saved)
      queryClient.setQueryData<InfiniteData<RatingPage>>(queryKey, (old) => {
        if (!old || old.pages.length === 0) {
          return {
            pages: [{ items: [], nextCursor: null, mine: saved }],
            pageParams: [undefined],
          }
        }
        return {
          ...old,
          pages: old.pages.map((page, index) => ({
            ...page,
            mine: index === 0 ? saved : page.mine,
            items: page.items.filter(
              (item) => item.id !== saved.id && !item.isMine
            ),
          })),
        }
      })
      void queryClient.invalidateQueries({
        queryKey,
        refetchType: "none",
      })
      router.refresh()
    },
    [queryClient, queryKey, router, updateSummary]
  )

  const handleRatingDeleted = React.useCallback(() => {
    updateSummary(null)
    queryClient.setQueryData<InfiniteData<RatingPage>>(queryKey, (old) => {
      if (!old) return old
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          mine: null,
          items: page.items.filter((item) => !item.isMine),
        })),
      }
    })
    void queryClient.invalidateQueries({
      queryKey,
      refetchType: "none",
    })
    router.refresh()
  }, [queryClient, queryKey, router, updateSummary])

  const formattedAvg =
    ratingAvg !== null && ratingCount > 0
      ? formatNumber(ratingAvg, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null
  const formattedCount = formatNumber(ratingCount)
  const signInHref = `/dang-nhap?next=${encodeURIComponent(returnTo)}`
  const problem =
    isError && error instanceof CommunityApiError ? error.problem : undefined

  return (
    <section
      id="ratings-section"
      ref={sectionRef}
      aria-labelledby={headingId}
      onFocusCapture={() => {
        if (!shouldLoad) setShouldLoad(true)
      }}
      className="scroll-mt-20 space-y-5 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div className="flex items-center gap-2">
          <StarIcon
            aria-hidden="true"
            className="size-5 fill-current text-warning-text"
          />
          <h2
            id={headingId}
            className="font-heading text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            {t("ratings.heading")}
          </h2>
        </div>

        <div
          data-testid="ratings-summary"
          className="flex flex-wrap items-center gap-3"
        >
          {formattedAvg !== null && ratingAvg !== null ? (
            <>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold text-foreground tabular-nums">
                  {formattedAvg}
                </span>
                <span className="text-sm text-muted-foreground">/ 5</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <StarRatingDisplay score={ratingAvg} size="sm" />
                <span
                  data-testid="ratings-count"
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {t("ratings.summaryCount", { count: formattedCount })}
                </span>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("ratings.summaryEmpty")}
            </p>
          )}
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
          <p className="text-sm text-muted-foreground">
            {t("ratings.guestPrompt")}
          </p>
          <Button asChild variant="primary" size="sm" className="shrink-0">
            <Link href={signInHref}>
              <LogInIcon aria-hidden="true" className="size-4" />
              <span>{t("ratings.guestSignInCta")}</span>
            </Link>
          </Button>
        </div>
      ) : isNovelAuthor ? (
        <InlineAlert
          variant="info"
          description={t("ratings.authorNotice")}
        />
      ) : !shouldLoad || isPending ? (
        <div
          aria-hidden="true"
          className="space-y-3 rounded-xl border border-border bg-background/60 p-4"
        >
          <Skeleton animated={shouldLoad} className="h-5 w-40" />
          <Skeleton animated={shouldLoad} className="h-9 w-52" />
          <Skeleton animated={shouldLoad} className="h-20 w-full rounded-lg" />
        </div>
      ) : isError && !data ? null : mine ? (
        <MyRatingCard
          novelSlug={novelSlug}
          returnTo={returnTo}
          rating={mine}
          onUpdated={handleRatingSaved}
          onDeleted={handleRatingDeleted}
        />
      ) : (
        <RatingForm
          novelSlug={novelSlug}
          returnTo={returnTo}
          mode="create"
          onSaved={handleRatingSaved}
        />
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">
          {t("ratings.listHeading")}
        </h3>

        {!shouldLoad ? (
          <RatingsListSkeleton animated={false} />
        ) : isPending ? (
          <LoadingState
            isLoading
            stage="skeleton"
            skeleton={<RatingsListSkeleton animated />}
            label={t("ratings.loadingList")}
          />
        ) : isError ? (
          <ErrorState
            code={problem?.code ?? "INTERNAL"}
            title={t("ratings.errorTitle")}
            message={error instanceof Error ? error.message : undefined}
            requestId={problem?.requestId}
            retryAfter={problem?.retryAfter}
            onRetry={() => {
              void refetch()
            }}
          />
        ) : publicRatings.length === 0 ? (
          mine && mine.moderationStatus === "approved" ? (
            <p className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-5 text-center text-sm text-muted-foreground">
              {t("ratings.emptyOthers")}
            </p>
          ) : (
            <EmptyState
              icon={<StarIcon className="size-5" />}
              title={t("ratings.emptyTitle")}
              description={t("ratings.emptyDesc")}
            />
          )
        ) : (
          <div aria-label={t("ratings.listAria")} className="space-y-3">
            {publicRatings.map((rating) => (
              <RatingItem
                key={rating.id}
                rating={rating}
                isAuthenticated={isAuthenticated}
                returnTo={returnTo}
              />
            ))}

            {hasNextPage ? (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  loading={isFetchingNextPage}
                  onClick={() => {
                    void fetchNextPage()
                  }}
                >
                  {t("ratings.loadMore")}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  )
}
