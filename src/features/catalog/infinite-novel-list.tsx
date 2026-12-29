"use client"

import * as React from "react"
import { useInfiniteQuery } from "@tanstack/react-query"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { NovelGrid } from "@/features/catalog/novel-grid"
import { serializeSearchQueryParams } from "@/features/catalog/search-params"
import type { Paginated } from "@/lib/contracts"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"
import { novelPageSchema, type NovelCard } from "@/lib/contracts/catalog"
import type { SearchQuery } from "@/lib/schemas/catalog"

export interface InfiniteNovelListProps {
  initialPage: Paginated<NovelCard>
  query: SearchQuery
  genreNames: Readonly<Record<string, string>>
}

class CatalogPageFetchError extends Error {
  readonly code: string
  readonly retryAfter?: number
  readonly requestId?: string

  constructor(options: {
    code: string
    retryAfter?: number
    requestId?: string
    message?: string
  }) {
    super(options.message ?? options.code)
    this.code = options.code
    this.retryAfter = options.retryAfter
    this.requestId = options.requestId
  }
}

const KNOWN_ERROR_CODES = new Set<string>(errorCodes)

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined
  const seconds = Number(headerValue.trim())
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined
  return Math.ceil(seconds)
}

async function parseCatalogError(response: Response): Promise<CatalogPageFetchError> {
  const retryAfter = parseRetryAfter(response.headers.get("Retry-After"))
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const rawCode = typeof record.code === "string" ? record.code : ""
      const code: ErrorCode | "UNKNOWN" = KNOWN_ERROR_CODES.has(rawCode)
        ? (rawCode as ErrorCode)
        : response.status === 429
          ? "RATE_LIMITED"
          : response.status >= 500
            ? "INTERNAL"
            : "UNKNOWN"

      return new CatalogPageFetchError({
        code,
        retryAfter:
          typeof record.retryAfter === "number" ? record.retryAfter : retryAfter,
        requestId:
          typeof record.requestId === "string"
            ? record.requestId
            : headerRequestId,
      })
    }
  } catch {
    // Non-JSON response falls back to status mapping.
  }

  return new CatalogPageFetchError({
    code:
      response.status === 429
        ? "RATE_LIMITED"
        : response.status >= 500
          ? "INTERNAL"
          : "UNKNOWN",
    retryAfter,
    requestId: headerRequestId,
  })
}

export function InfiniteNovelList({
  initialPage,
  query,
  genreNames,
}: InfiniteNovelListProps) {
  const baseParams = React.useMemo(
    () =>
      serializeSearchQueryParams(query, {
        includeDefaults: false,
      }),
    [query]
  )
  const filterKey = baseParams.toString()

  const [unavailableForKey, setUnavailableForKey] = React.useState<string | null>(
    null
  )
  const isEndpointUnavailable = unavailableForKey === filterKey

  const sentinelRef = React.useRef<HTMLDivElement | null>(null)
  const isIntersectingRef = React.useRef(false)
  const scrollTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const {
    data,
    error,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: ["catalog", "novels", filterKey],
    initialPageParam: null as string | null,
    initialData: {
      pages: [initialPage],
      pageParams: [null],
    },
    retry: false,
    staleTime: 60 * 1000,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    queryFn: async ({ pageParam, signal }) => {
      const requestParams = new URLSearchParams(filterKey)
      if (pageParam) {
        requestParams.set("cursor", pageParam)
      }

      let response: Response
      try {
        response = await fetch(`/api/v1/novels?${requestParams.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          signal,
        })
      } catch {
        throw new CatalogPageFetchError({ code: "NETWORK" })
      }

      // P2-01 route may not be merged yet; silently keep SSR page and hide load-more.
      if (response.status === 404) {
        setUnavailableForKey(filterKey)
        return { items: [], nextCursor: null }
      }

      if (!response.ok) {
        throw await parseCatalogError(response)
      }

      const json: unknown = await response.json()
      return novelPageSchema.parse(json)
    },
  })

  const novels = React.useMemo(() => {
    const pages = data?.pages ?? [initialPage]
    const seen = new Set<string>()
    const merged: NovelCard[] = []
    for (const page of pages) {
      for (const novel of page.items) {
        if (!seen.has(novel.id)) {
          seen.add(novel.id)
          merged.push(novel)
        }
      }
    }
    return merged
  }, [data?.pages, initialPage])

  const canLoadMore = Boolean(
    hasNextPage && !isEndpointUnavailable && !isFetchNextPageError
  )

  React.useEffect(() => {
    const target = sentinelRef.current
    if (!target || !canLoadMore || isFetchingNextPage) return
    if (typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      (entries) => {
        isIntersectingRef.current = entries.some((entry) => entry.isIntersecting)
      },
      { rootMargin: "120px" }
    )

    observer.observe(target)

    const handleScroll = () => {
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current)
      }
      scrollTimerRef.current = setTimeout(() => {
        if (isIntersectingRef.current && window.scrollY > 0) {
          void fetchNextPage()
        }
      }, 150)
    }

    window.addEventListener("scroll", handleScroll, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", handleScroll)
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current)
        scrollTimerRef.current = null
      }
    }
  }, [canLoadMore, fetchNextPage, isFetchingNextPage])

  const handleLoadMoreClick = () => {
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current)
      scrollTimerRef.current = null
    }
    void fetchNextPage()
  }

  const fetchError =
    isFetchNextPageError && error instanceof CatalogPageFetchError
      ? error
      : isFetchNextPageError
        ? new CatalogPageFetchError({ code: "UNKNOWN" })
        : null

  return (
    <div className="space-y-6">
      <NovelGrid novels={novels} genreNames={genreNames} preloadFirstCount={3} />

      {fetchError ? (
        <ErrorState
          code={fetchError.code}
          retryAfter={fetchError.retryAfter}
          requestId={fetchError.requestId}
          onRetry={() => {
            void fetchNextPage()
          }}
        />
      ) : null}

      {canLoadMore ? (
        <div
          ref={sentinelRef}
          className="flex flex-col items-center justify-center gap-2 pt-2"
        >
          <Button
            type="button"
            variant="outline"
            loading={isFetchingNextPage}
            onClick={handleLoadMoreClick}
          >
            <span>
              {isFetchingNextPage
                ? t("catalog.loadingMore")
                : t("catalog.loadMore")}
            </span>
          </Button>
        </div>
      ) : !fetchError && !isEndpointUnavailable && novels.length > 0 ? (
        <p className="text-center text-xs text-muted-foreground">
          {t("catalog.endOfList")}
        </p>
      ) : null}
    </div>
  )
}
