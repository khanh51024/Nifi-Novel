"use client"

import * as React from "react"
import Link from "next/link"
import { BookOpenIcon } from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { NovelCover } from "@/features/catalog/novel-cover"
import {
  GUEST_HISTORY_KEY,
  guestHistory,
  type GuestHistoryItem,
} from "@/lib/history/guest-history"

const EMPTY_HISTORY: GuestHistoryItem[] = []

let cachedRaw: string | null | undefined
let cachedItems: GuestHistoryItem[] = EMPTY_HISTORY

function getClientSnapshot(): GuestHistoryItem[] {
  if (typeof window === "undefined") return EMPTY_HISTORY
  try {
    const raw = window.localStorage.getItem(GUEST_HISTORY_KEY)
    if (raw === cachedRaw) return cachedItems
    cachedRaw = raw
    cachedItems = raw ? guestHistory.read() : EMPTY_HISTORY
    return cachedItems
  } catch {
    return EMPTY_HISTORY
  }
}

function getServerSnapshot(): GuestHistoryItem[] {
  return EMPTY_HISTORY
}

function subscribeGuestHistory(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === GUEST_HISTORY_KEY) {
      cachedRaw = undefined
      onStoreChange()
    }
  }

  window.addEventListener("storage", handleStorage)
  return () => window.removeEventListener("storage", handleStorage)
}

export function ContinueReadingRail() {
  // TODO(P2-06): hợp nhất lịch sử đọc từ GET /api/v1/me/history khi đã đăng nhập.
  const items = React.useSyncExternalStore(
    subscribeGuestHistory,
    getClientSnapshot,
    getServerSnapshot
  )

  if (items.length === 0) return null

  const visibleItems = items.slice(0, 6)

  return (
    <section
      aria-labelledby="continue-reading-heading"
      className="space-y-4"
    >
      <div className="space-y-1">
        <h2
          id="continue-reading-heading"
          className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl"
        >
          {t("home.continueReadingTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("home.continueReadingSubtitle")}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleItems.map((item) => {
          const percentValue = Math.max(
            0,
            Math.min(100, Math.round(item.percent * 100))
          )
          const formattedChapter = formatNumber(item.chapter.number)
          const chapterHref = `/truyen/${item.novel.slug}/chuong-${item.chapter.number}`

          return (
            <article
              key={`${item.novelId}-${item.chapterId}`}
              className="group relative flex items-center gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/40 focus-within:ring-2 focus-within:ring-ring"
            >
              <NovelCover
                coverUrl={item.novel.coverUrl}
                title={item.novel.title}
                sizes="64px"
                className="h-20 w-14 shrink-0"
              />

              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <h3 className="font-heading text-sm font-semibold leading-snug text-card-foreground">
                  <Link
                    href={chapterHref}
                    prefetch={false}
                    aria-label={t("home.continueReadingAction", {
                      title: item.novel.title,
                    })}
                    className="line-clamp-1 break-words outline-none transition-colors after:absolute after:inset-0 group-hover:text-primary"
                  >
                    {item.novel.title}
                  </Link>
                </h3>

                <p className="line-clamp-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <BookOpenIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>
                    {percentValue > 0
                      ? t("home.continueReadingProgress", {
                          number: formattedChapter,
                          percent: formatNumber(percentValue),
                        })
                      : t("home.continueReadingChapterOnly", {
                          number: formattedChapter,
                        })}
                  </span>
                </p>

                <div
                  aria-hidden="true"
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
                    style={{ width: `${percentValue}%` }}
                  />
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
