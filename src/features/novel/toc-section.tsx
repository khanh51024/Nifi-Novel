"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import {
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ListOrderedIcon,
} from "lucide-react"
import { cn } from "cn"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { formatDate, formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useGuestNovelChapter } from "@/features/novel/guest-novel-history"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"
import {
  tocRangeSchema,
  type TocItem,
  type TocRange,
} from "@/lib/contracts/catalog"

const RANGE_SIZE = 100
const KNOWN_CODES = new Set<string>(errorCodes)

export interface TocSectionProps {
  novelId: string
  novelSlug: string
  initialToc: TocRange
  isAuthenticated?: boolean
  serverHistoryChapterNumber?: number | null
}

class TocFetchError extends Error {
  readonly code: string
  readonly retryAfter?: number
  readonly requestId?: string

  constructor(options: {
    code: string
    retryAfter?: number
    requestId?: string
  }) {
    super(options.code)
    this.code = options.code
    this.retryAfter = options.retryAfter
    this.requestId = options.requestId
  }
}

async function parseTocError(response: Response): Promise<TocFetchError> {
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined
  const retryAfterRaw = response.headers.get("Retry-After")
  const retryAfter =
    retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.ceil(Number(retryAfterRaw))
      : undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const rawCode = typeof record.code === "string" ? record.code : ""
      const code: ErrorCode | "UNKNOWN" = KNOWN_CODES.has(rawCode)
        ? (rawCode as ErrorCode)
        : response.status === 429
          ? "RATE_LIMITED"
          : response.status >= 500
            ? "INTERNAL"
            : "UNKNOWN"
      return new TocFetchError({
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
    // Non-JSON response falls through to status-based error.
  }

  return new TocFetchError({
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

function buildRanges(total: number): Array<{ index: number; from: number; to: number }> {
  if (total <= 0) return []
  const count = Math.ceil(total / RANGE_SIZE)
  return Array.from({ length: count }, (_, index) => {
    const from = index * RANGE_SIZE + 1
    const to = Math.min((index + 1) * RANGE_SIZE, total)
    return { index, from, to }
  })
}

function formatChapterHeading(item: TocItem): string {
  const prefix =
    item.label?.trim() ||
    t("novel.tocChapterPrefix", { number: formatNumber(item.number) })
  const title = item.title.trim()
  if (!title) return prefix
  const normalizedTitle = title.toLowerCase()
  const normalizedPrefix = prefix.toLowerCase()
  const defaultPrefix = `chương ${item.number}`
  if (normalizedTitle === normalizedPrefix || normalizedTitle === defaultPrefix) {
    return prefix
  }
  if (normalizedTitle.startsWith(`${normalizedPrefix}:`) || normalizedTitle.startsWith(`${defaultPrefix}:`)) {
    return title
  }
  return `${prefix}: ${title}`
}

function TocRangeSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="divide-y divide-border rounded-xl border border-border bg-card"
    >
      {Array.from({ length: 8 }, (_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  )
}

export function TocSection({
  novelId,
  novelSlug,
  initialToc,
  isAuthenticated = false,
  serverHistoryChapterNumber = null,
}: TocSectionProps) {
  const totalChapters = initialToc.total
  const ranges = React.useMemo(() => buildRanges(totalChapters), [totalChapters])
  const [activeRangeIndex, setActiveRangeIndex] = React.useState(0)
  const [jumpValue, setJumpValue] = React.useState("")
  const [jumpError, setJumpError] = React.useState<string | null>(null)
  const [highlightedChapter, setHighlightedChapter] = React.useState<number | null>(
    null
  )
  const pendingJumpRef = React.useRef<number | null>(null)

  const guestChapterNumber = useGuestNovelChapter(novelId, !isAuthenticated)
  const lastReadChapterNumber = isAuthenticated
    ? serverHistoryChapterNumber
    : guestChapterNumber

  const activeRange = ranges[activeRangeIndex] ?? {
    index: 0,
    from: initialToc.from,
    to: initialToc.to,
  }

  const matchesInitialRange =
    activeRange.from === initialToc.from && activeRange.to === initialToc.to

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["novel-toc", novelSlug, activeRange.from, activeRange.to],
    enabled: totalChapters > 0,
    initialData: matchesInitialRange ? initialToc : undefined,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async ({ signal }) => {
      let response: Response
      try {
        response = await fetch(
          `/api/v1/novels/${encodeURIComponent(novelSlug)}/chapters?from=${activeRange.from}&to=${activeRange.to}`,
          {
            method: "GET",
            credentials: "same-origin",
            signal,
          }
        )
      } catch {
        throw new TocFetchError({ code: "NETWORK" })
      }

      if (!response.ok) {
        throw await parseTocError(response)
      }

      const json: unknown = await response.json()
      return tocRangeSchema.parse(json)
    },
  })

  React.useEffect(() => {
    const targetChapter = pendingJumpRef.current
    if (targetChapter === null || !data) return
    const targetItem = document.getElementById(`toc-chapter-${targetChapter}`)
    if (!targetItem) {
      if (data.from <= targetChapter && targetChapter <= data.to) {
        pendingJumpRef.current = null
      }
      return
    }

    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    targetItem.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    })
    const link = targetItem.querySelector("a")
    if (link instanceof HTMLElement) {
      link.focus({ preventScroll: true })
    }
    pendingJumpRef.current = null
  }, [data, highlightedChapter])

  const handleJumpSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (totalChapters <= 0) return

    const parsed = Number(jumpValue.trim())
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > totalChapters) {
      setJumpError(
        t("novel.tocJumpInvalid", { max: formatNumber(totalChapters) })
      )
      return
    }

    setJumpError(null)
    const targetRangeIndex = Math.min(
      ranges.length - 1,
      Math.floor((parsed - 1) / RANGE_SIZE)
    )
    pendingJumpRef.current = parsed
    setHighlightedChapter(parsed)
    setActiveRangeIndex(targetRangeIndex)
  }

  const tocError =
    isError && error instanceof TocFetchError
      ? error
      : isError
        ? new TocFetchError({ code: "UNKNOWN" })
        : null

  const tocBody = (
    <div className="space-y-4">
      <div aria-live="polite" className="sr-only">
        {t("novel.tocRangeOption", {
          from: formatNumber(activeRange.from),
          to: formatNumber(activeRange.to),
        })}
      </div>

      {tocError ? (
        <ErrorState
          code={tocError.code}
          retryAfter={tocError.retryAfter}
          requestId={tocError.requestId}
          onRetry={() => {
            void refetch()
          }}
        />
      ) : isPending ? (
        <TocRangeSkeleton />
      ) : data && data.items.length > 0 ? (
        <ol className="divide-y divide-border rounded-xl border border-border bg-background/50">
          {data.items.map((item) => {
            const isLastRead = lastReadChapterNumber === item.number
            const isHighlighted = highlightedChapter === item.number
            const formattedDate = item.publishedAt
              ? formatDate(item.publishedAt, {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  timeZone: "Asia/Ho_Chi_Minh",
                })
              : null

            return (
              <li
                key={item.id}
                id={`toc-chapter-${item.number}`}
                className={cn(
                  "[content-visibility:auto] [contain-intrinsic-size:auto_3.25rem]",
                  isHighlighted && "bg-accent/60"
                )}
              >
                <Link
                  href={`/truyen/${novelSlug}/chuong-${item.number}`}
                  prefetch={false}
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/70 focus-visible:bg-muted/70"
                >
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {item.volume !== null ? (
                      <Badge
                        variant="outline"
                        className="h-5 shrink-0 px-1.5 text-[11px] tabular-nums"
                      >
                        {t("novel.tocVolumePrefix", {
                          volume: formatNumber(item.volume),
                        })}
                      </Badge>
                    ) : null}

                    <span className="min-w-0 truncate font-medium text-foreground">
                      {formatChapterHeading(item)}
                    </span>

                    {isLastRead ? (
                      <Badge
                        variant="secondary"
                        className="h-5 shrink-0 px-2 text-[11px]"
                      >
                        {t("novel.tocReadMarker")}
                      </Badge>
                    ) : null}
                  </span>

                  {formattedDate ? (
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formattedDate}
                    </span>
                  ) : null}
                </Link>
              </li>
            )
          })}
        </ol>
      ) : (
        <EmptyState
          icon={<BookOpenIcon className="size-5" />}
          title={t("novel.tocEmptyTitle")}
          description={t("novel.tocEmptyRangeDesc", {
            from: formatNumber(activeRange.from),
            to: formatNumber(activeRange.to),
          })}
        />
      )}
    </div>
  )

  return (
    <section
      aria-labelledby="novel-toc-heading"
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <ListOrderedIcon
            aria-hidden="true"
            className="size-5 text-primary"
          />
          <h2
            id="novel-toc-heading"
            className="font-heading text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            {t("novel.tocHeading")}
          </h2>
          <Badge variant="secondary" className="tabular-nums">
            {t("novel.tocTotalChapters", {
              count: formatNumber(totalChapters),
            })}
          </Badge>
        </div>

        {totalChapters > 0 ? (
          <form
            onSubmit={handleJumpSubmit}
            className="flex flex-wrap items-start gap-2"
            noValidate
          >
            <div className="space-y-1">
              <Label htmlFor="toc-jump-input" className="sr-only">
                {t("novel.tocJumpLabel")}
              </Label>
              <Input
                id="toc-jump-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={totalChapters}
                value={jumpValue}
                onChange={(event) => {
                  setJumpValue(event.target.value)
                  if (jumpError) setJumpError(null)
                }}
                aria-invalid={Boolean(jumpError) || undefined}
                aria-describedby={jumpError ? "toc-jump-error" : undefined}
                placeholder={t("novel.tocJumpPlaceholder")}
                className="h-9 w-40 bg-background tabular-nums"
              />
              {jumpError ? (
                <p
                  id="toc-jump-error"
                  role="alert"
                  className="text-xs font-medium text-destructive-text"
                >
                  {jumpError}
                </p>
              ) : null}
            </div>
            <Button type="submit" variant="secondary" size="md">
              {t("novel.tocJumpSubmit")}
            </Button>
          </form>
        ) : null}
      </div>

      {totalChapters === 0 ? (
        <EmptyState
          icon={<BookOpenIcon className="size-5" />}
          title={t("novel.tocEmptyTitle")}
          description={t("novel.tocEmptyDesc")}
        />
      ) : ranges.length > 1 && ranges.length <= 6 ? (
        <Tabs
          value={String(activeRangeIndex)}
          onValueChange={(value) => {
            pendingJumpRef.current = null
            setHighlightedChapter(null)
            setActiveRangeIndex(Number(value))
          }}
          className="space-y-4"
        >
          <TabsList
            aria-label={t("novel.tocRangeLabel")}
            className="h-auto w-full flex-wrap justify-start gap-1 p-1 group-data-horizontal/tabs:h-auto"
          >
            {ranges.map((range) => (
              <TabsTrigger
                key={range.index}
                value={String(range.index)}
                className="h-auto min-h-8 flex-none px-3 py-1.5 text-xs tabular-nums sm:text-sm"
              >
                {t("novel.tocRangeOption", {
                  from: formatNumber(range.from),
                  to: formatNumber(range.to),
                })}
              </TabsTrigger>
            ))}
          </TabsList>

          {ranges.map((range) => (
            <TabsContent key={range.index} value={String(range.index)}>
              {range.index === activeRangeIndex ? tocBody : null}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <div className="space-y-4">
          {ranges.length > 6 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label
                  htmlFor="toc-range-select"
                  className="text-sm font-medium text-muted-foreground"
                >
                  {t("novel.tocRangeLabel")}
                </Label>
                <Select
                  value={String(activeRangeIndex)}
                  onValueChange={(value) => {
                    pendingJumpRef.current = null
                    setHighlightedChapter(null)
                    setActiveRangeIndex(Number(value))
                  }}
                >
                  <SelectTrigger
                    id="toc-range-select"
                    className="min-w-44 bg-background tabular-nums"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ranges.map((range) => (
                      <SelectItem
                        key={range.index}
                        value={String(range.index)}
                        className="tabular-nums"
                      >
                        {t("novel.tocRangeOption", {
                          from: formatNumber(range.from),
                          to: formatNumber(range.to),
                        })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={activeRangeIndex === 0}
                  onClick={() => {
                    pendingJumpRef.current = null
                    setHighlightedChapter(null)
                    setActiveRangeIndex((prev) => Math.max(0, prev - 1))
                  }}
                >
                  <ChevronLeftIcon aria-hidden="true" className="size-4" />
                  <span>{t("novel.tocPrevRange")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={activeRangeIndex >= ranges.length - 1}
                  onClick={() => {
                    pendingJumpRef.current = null
                    setHighlightedChapter(null)
                    setActiveRangeIndex((prev) =>
                      Math.min(ranges.length - 1, prev + 1)
                    )
                  }}
                >
                  <span>{t("novel.tocNextRange")}</span>
                  <ChevronRightIcon aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          ) : null}

          {tocBody}
        </div>
      )}
    </section>
  )
}
