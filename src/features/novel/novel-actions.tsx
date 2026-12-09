"use client"

import Link from "next/link"
import { BookOpenIcon, PlayIcon } from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { FavoriteButton } from "@/features/novel/favorite-button"
import { useGuestNovelChapter } from "@/features/novel/guest-novel-history"
import type { TocItem } from "@/lib/contracts/catalog"

export interface NovelActionsProps {
  novelId: string
  novelSlug: string
  firstChapter: TocItem | null
  latestChapter: TocItem | null
  initialFavoriteCount: number
  initialFavorited: boolean
  isAuthenticated: boolean
  serverHistoryChapterNumber: number | null
}

export function NovelActions({
  novelId,
  novelSlug,
  firstChapter,
  latestChapter,
  initialFavoriteCount,
  initialFavorited,
  isAuthenticated,
  serverHistoryChapterNumber,
}: NovelActionsProps) {
  const guestChapterNumber = useGuestNovelChapter(novelId, !isAuthenticated)
  const continueChapterNumber = isAuthenticated
    ? serverHistoryChapterNumber
    : guestChapterNumber

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {continueChapterNumber !== null ? (
          <>
            <Button asChild variant="primary" size="lg">
              <Link
                href={`/truyen/${novelSlug}/chuong-${continueChapterNumber}`}
                prefetch={false}
              >
                <PlayIcon aria-hidden="true" className="size-4" />
                <span>
                  {t("novel.continueReading", {
                    number: formatNumber(continueChapterNumber),
                  })}
                </span>
              </Link>
            </Button>

            {firstChapter ? (
              <Button asChild variant="outline" size="lg">
                <Link
                  href={`/truyen/${novelSlug}/chuong-${firstChapter.number}`}
                  prefetch={false}
                >
                  <BookOpenIcon aria-hidden="true" className="size-4" />
                  <span>{t("novel.readFromStart")}</span>
                </Link>
              </Button>
            ) : null}
          </>
        ) : firstChapter ? (
          <Button asChild variant="primary" size="lg">
            <Link
              href={`/truyen/${novelSlug}/chuong-${firstChapter.number}`}
              prefetch={false}
            >
              <BookOpenIcon aria-hidden="true" className="size-4" />
              <span>{t("novel.readFromStart")}</span>
            </Link>
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="lg" disabled>
            <BookOpenIcon aria-hidden="true" className="size-4" />
            <span>{t("novel.noPublicChaptersBtn")}</span>
          </Button>
        )}

        <FavoriteButton
          novelId={novelId}
          novelSlug={novelSlug}
          initialFavorited={initialFavorited}
          initialFavoriteCount={initialFavoriteCount}
          isAuthenticated={isAuthenticated}
        />
      </div>

      {latestChapter ? (
        <p className="text-xs text-muted-foreground sm:text-sm">
          <Link
            href={`/truyen/${novelSlug}/chuong-${latestChapter.number}`}
            prefetch={false}
            className="underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {t("novel.latestChapterLink", {
              title: latestChapter.title,
            })}
          </Link>
        </p>
      ) : null}
    </div>
  )
}
