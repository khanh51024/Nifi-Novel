"use client"

import * as React from "react"
import Link from "next/link"
import { BookOpenIcon, PlayIcon, Trash2Icon } from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { notify } from "@/components/common/notify"
import { ProgressBar } from "@/components/common/progress-bar"
import { formatNumber, formatRelativeTime, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { NovelCover } from "@/features/catalog/novel-cover"
import { parseLibraryProblem } from "@/features/library/library-api"
import type { Paginated } from "@/lib/contracts"
import { historyPageSchema, type HistoryItem } from "@/lib/contracts/library"

export interface HistoryListProps {
  initialPage: Paginated<HistoryItem>
}

export function HistoryList({ initialPage }: HistoryListProps) {
  const [items, setItems] = React.useState<HistoryItem[]>(initialPage.items)
  const [nextCursor, setNextCursor] = React.useState<string | null>(
    initialPage.nextCursor
  )
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [clearingAll, setClearingAll] = React.useState(false)
  const [clearDialogOpen, setClearDialogOpen] = React.useState(false)
  const [pendingIds, setPendingIds] = React.useState<Set<string>>(
    () => new Set()
  )

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)

    try {
      const response = await fetch(
        `/api/v1/me/history?cursor=${encodeURIComponent(nextCursor)}&limit=20`,
        {
          method: "GET",
          credentials: "same-origin",
        }
      )

      if (!response.ok) {
        notify.fromProblem(
          await parseLibraryProblem(response, t("library.history.errorFallback"))
        )
        return
      }

      const json: unknown = await response.json()
      const parsed = historyPageSchema.parse(json)
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.novelId))
        const incoming = parsed.items.filter((item) => !seen.has(item.novelId))
        return [...prev, ...incoming]
      })
      setNextCursor(parsed.nextCursor)
    } catch {
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setLoadingMore(false)
    }
  }

  const handleRemoveItem = async (target: HistoryItem) => {
    if (pendingIds.has(target.novelId) || clearingAll) return

    const snapshotItems = items
    setPendingIds((prev) => new Set(prev).add(target.novelId))
    setItems((prev) => prev.filter((item) => item.novelId !== target.novelId))

    try {
      const response = await fetch(
        `/api/v1/me/history/${encodeURIComponent(target.novelId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )

      if (!response.ok) {
        setItems(snapshotItems)
        notify.fromProblem(
          await parseLibraryProblem(response, t("library.history.errorFallback"))
        )
        return
      }

      notify.success(t("library.history.removeSuccess"))
    } catch {
      setItems(snapshotItems)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev)
        next.delete(target.novelId)
        return next
      })
    }
  }

  const handleClearAll = async () => {
    if (clearingAll) return

    const snapshotItems = items
    const snapshotCursor = nextCursor
    setClearingAll(true)
    setItems([])
    setNextCursor(null)

    try {
      const response = await fetch("/api/v1/me/history/all", {
        method: "DELETE",
        credentials: "same-origin",
      })

      if (!response.ok) {
        setItems(snapshotItems)
        setNextCursor(snapshotCursor)
        notify.fromProblem(
          await parseLibraryProblem(response, t("library.history.errorFallback"))
        )
        return
      }

      setClearDialogOpen(false)
      notify.success(t("library.history.clearAllSuccess"))
    } catch {
      setItems(snapshotItems)
      setNextCursor(snapshotCursor)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setClearingAll(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {t("library.history.title")}
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            {t("library.history.description")}
          </p>
        </div>

        {items.length > 0 ? (
          <ConfirmDialog
            open={clearDialogOpen}
            onOpenChange={setClearDialogOpen}
            destructive
            title={t("library.history.clearAllConfirmTitle")}
            description={t("library.history.clearAllConfirmDesc")}
            confirmLabel={t("library.history.clearAllConfirmButton")}
            loading={clearingAll}
            onConfirm={handleClearAll}
            trigger={
              <Button type="button" variant="outline" size="sm">
                <Trash2Icon aria-hidden="true" className="size-4" />
                <span>{t("library.history.clearAllAction")}</span>
              </Button>
            }
          />
        ) : null}
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<BookOpenIcon className="size-5" />}
          title={t("library.history.emptyTitle")}
          description={t("library.history.emptyDesc")}
          action={
            <Button asChild variant="primary">
              <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <ul className="space-y-3">
            {items.map((item) => {
              const title =
                item.novel?.title ?? t("library.history.removedNovelTitle")
              const pct = Math.round(item.percent * 100)
              const continueHref =
                item.novel && item.chapter
                  ? `/truyen/${item.novel.slug}/chuong-${item.chapter.number}?p=${item.paragraphIndex}`
                  : null

              return (
                <li key={item.novelId}>
                  <Card>
                    <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 gap-3">
                        <NovelCover
                          coverUrl={item.novel?.coverUrl ?? null}
                          title={title}
                          sizes="64px"
                          className="h-24 w-16 shrink-0"
                        />

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h2 className="min-w-0 font-heading text-base font-semibold text-foreground sm:text-lg">
                              {item.novel ? (
                                <Link
                                  href={`/truyen/${item.novel.slug}`}
                                  prefetch={false}
                                  className="line-clamp-1 underline-offset-4 hover:text-primary hover:underline"
                                >
                                  {title}
                                </Link>
                              ) : (
                                <span className="line-clamp-1 text-muted-foreground">
                                  {title}
                                </span>
                              )}
                            </h2>

                            <time
                              dateTime={item.updatedAt}
                              suppressHydrationWarning
                              className="shrink-0 text-xs text-muted-foreground"
                            >
                              {formatRelativeTime(item.updatedAt)}
                            </time>
                          </div>

                          {item.chapter ? (
                            <p className="line-clamp-1 text-sm text-muted-foreground">
                              {t("library.history.chapterLabel", {
                                number: formatNumber(item.chapter.number),
                                title: item.chapter.title,
                              })}
                            </p>
                          ) : null}

                          <ProgressBar
                            value={pct}
                            label={t("library.history.progressLabel")}
                            className="max-w-sm"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                        {continueHref ? (
                          <Button asChild variant="primary" size="sm">
                            <Link href={continueHref} prefetch={false}>
                              <PlayIcon aria-hidden="true" className="size-3.5" />
                              <span>{t("library.history.continueAction")}</span>
                            </Link>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={t("library.history.removeAria", { title })}
                          loading={pendingIds.has(item.novelId)}
                          onClick={() => {
                            void handleRemoveItem(item)
                          }}
                        >
                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                          <span>{t("library.history.removeAction")}</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              )
            })}
          </ul>

          {nextCursor ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                loading={loadingMore}
                onClick={() => {
                  void handleLoadMore()
                }}
              >
                {loadingMore
                  ? t("library.history.loadingMore")
                  : t("library.history.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
