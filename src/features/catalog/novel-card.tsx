import Link from "next/link"
import { cn } from "cn"
import { BookTextIcon, HeartIcon, LanguagesIcon, StarIcon } from "lucide-react"

import { formatDate, formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { MatureBadge } from "@/features/catalog/mature-badge"
import { NovelCover } from "@/features/catalog/novel-cover"
import type { NovelCard as NovelCardData } from "@/lib/contracts/catalog"

export interface NovelCardProps {
  novel: NovelCardData
  genreNames?: Readonly<Record<string, string>>
  variant?: "default" | "compact" | "featured"
  rank?: number
  preloadCover?: boolean
  className?: string
}

const STATUS_CLASS: Record<NovelCardData["status"], string> = {
  ongoing: "border-info-border bg-info-bg text-info-text",
  completed: "border-success-border bg-success-bg text-success-text",
  hiatus: "border-warning-border bg-warning-bg text-warning-text",
}

const LANG_LABEL_KEY: Record<
  NovelCardData["sourceLang"],
  "catalog.lang.vi" | "catalog.lang.en" | "catalog.lang.zh"
> = {
  vi: "catalog.lang.vi",
  en: "catalog.lang.en",
  zh: "catalog.lang.zh",
}

const LANG_SHORT_KEY: Record<
  NovelCardData["sourceLang"],
  "catalog.langShort.vi" | "catalog.langShort.en" | "catalog.langShort.zh"
> = {
  vi: "catalog.langShort.vi",
  en: "catalog.langShort.en",
  zh: "catalog.langShort.zh",
}

const STATUS_LABEL_KEY: Record<
  NovelCardData["status"],
  "catalog.status.ongoing" | "catalog.status.completed" | "catalog.status.hiatus"
> = {
  ongoing: "catalog.status.ongoing",
  completed: "catalog.status.completed",
  hiatus: "catalog.status.hiatus",
}

export function NovelCard({
  novel,
  genreNames,
  variant = "default",
  rank,
  preloadCover = false,
  className,
}: NovelCardProps) {
  const isFeatured = variant === "featured"
  const isCompact = variant === "compact"
  const href = `/truyen/${novel.slug}`

  const formattedChapters = formatNumber(novel.chapterCount)
  const formattedFavorites = formatNumber(novel.favoriteCount)
  const formattedRating =
    novel.ratingAvg !== null
      ? formatNumber(novel.ratingAvg, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null
  const formattedUpdatedAt = formatDate(novel.updatedAt, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  })

  const visibleGenres = isCompact ? [] : novel.genres.slice(0, 2)
  const originalLangAttr = novel.sourceLang === "zh" ? "zh-Hans" : novel.sourceLang

  return (
    <article
      className={cn(
        "group relative flex gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-card/90 focus-within:ring-2 focus-within:ring-ring",
        isFeatured && "border-primary/25 bg-card p-3.5 shadow-xs",
        className
      )}
    >
      <NovelCover
        coverUrl={novel.coverUrl}
        title={novel.title}
        preload={preloadCover}
        sizes={isFeatured ? "96px" : "80px"}
        className={cn(
          "shrink-0",
          isFeatured ? "h-32 w-24" : "h-28 w-20"
        )}
      />

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-0.5">
        <div className="min-w-0 space-y-1">
          <div className="flex items-start gap-2">
            {rank !== undefined ? (
              <span
                className={cn(
                  "inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded-md border px-1.5 font-mono text-xs font-bold tabular-nums",
                  rank === 1
                    ? "border-warning-border bg-warning-bg text-warning-text"
                    : rank <= 3
                      ? "border-primary/30 bg-primary text-primary-foreground"
                      : "border-border bg-muted text-foreground"
                )}
              >
                <span className="sr-only">
                  {t("rankings.rankSrOnly", { rank: formatNumber(rank) })}
                </span>
                <span aria-hidden="true">
                  {t("rankings.rankBadge", { rank: formatNumber(rank) })}
                </span>
              </span>
            ) : null}
            <h3 className="min-w-0 flex-1 font-heading text-sm font-semibold leading-snug text-card-foreground sm:text-base">
              <Link
                href={href}
                prefetch={false}
                className="line-clamp-2 break-words outline-none transition-colors after:absolute after:inset-0 group-hover:text-primary"
              >
                {novel.title}
              </Link>
            </h3>
            {novel.isMature ? (
              <MatureBadge className="shrink-0" />
            ) : null}
          </div>

          {novel.titleOriginal && !isCompact ? (
            <p
              lang={originalLangAttr}
              className="line-clamp-1 font-serif text-xs text-muted-foreground"
            >
              {novel.titleOriginal}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <Badge
              variant="outline"
              className={cn("h-5 px-2 text-[11px]", STATUS_CLASS[novel.status])}
            >
              {t(STATUS_LABEL_KEY[novel.status])}
            </Badge>

            <Badge
              variant="secondary"
              aria-label={`${t("catalog.sourceLangLabel")}: ${t(LANG_LABEL_KEY[novel.sourceLang])}`}
              title={t(LANG_LABEL_KEY[novel.sourceLang])}
              className="h-5 px-2 text-[11px]"
            >
              {t(LANG_SHORT_KEY[novel.sourceLang])}
            </Badge>

            {novel.hasVietnamese ? (
              <Badge
                variant="outline"
                className="h-5 gap-1 border-border bg-background/60 px-2 text-[11px] text-foreground"
              >
                <LanguagesIcon aria-hidden="true" className="size-3" />
                <span>{t("catalog.hasVietnamese")}</span>
              </Badge>
            ) : null}
          </div>

          {visibleGenres.length > 0 ? (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {visibleGenres.map((genreSlug) => (
                <span
                  key={genreSlug}
                  className="inline-flex max-w-full items-center truncate rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >
                  {genreNames?.[genreSlug] ?? genreSlug}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1">
            <BookTextIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{t("catalog.chaptersCount", { count: formattedChapters })}</span>
          </span>

          <span
            className="inline-flex items-center gap-1"
            aria-label={t("catalog.favoritesCountLabel", {
              count: formattedFavorites,
            })}
          >
            <HeartIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{formattedFavorites}</span>
          </span>

          {formattedRating !== null ? (
            <span
              className="inline-flex items-center gap-1 font-medium text-foreground"
              aria-label={t("catalog.ratingAvgLabel", { rating: formattedRating })}
            >
              <StarIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 fill-current text-warning-text"
              />
              <span>{formattedRating}</span>
            </span>
          ) : null}

          {!isCompact ? (
            <span className="hidden text-[11px] sm:inline">
              {t("catalog.updatedAtLabel", { date: formattedUpdatedAt })}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}
