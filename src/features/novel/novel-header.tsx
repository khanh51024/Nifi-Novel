import type * as React from "react"
import Link from "next/link"
import { cn } from "cn"
import {
  BookTextIcon,
  CalendarIcon,
  ChevronRightIcon,
  EyeIcon,
  HeartIcon,
  LanguagesIcon,
  StarIcon,
  UserIcon,
} from "lucide-react"

import { formatDate, formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { MatureBadge } from "@/features/catalog/mature-badge"
import { NovelCover } from "@/features/catalog/novel-cover"
import type { NovelDetail } from "@/lib/contracts/catalog"

export interface NovelHeaderProps {
  novel: NovelDetail
  actionsSlot: React.ReactNode
}

const STATUS_CLASS: Record<NovelDetail["status"], string> = {
  ongoing: "border-info-border bg-info-bg text-info-text",
  completed: "border-success-border bg-success-bg text-success-text",
  hiatus: "border-warning-border bg-warning-bg text-warning-text",
}

const STATUS_LABEL_KEY: Record<
  NovelDetail["status"],
  "catalog.status.ongoing" | "catalog.status.completed" | "catalog.status.hiatus"
> = {
  ongoing: "catalog.status.ongoing",
  completed: "catalog.status.completed",
  hiatus: "catalog.status.hiatus",
}

const LANG_LABEL_KEY: Record<
  NovelDetail["sourceLang"],
  "catalog.lang.vi" | "catalog.lang.en" | "catalog.lang.zh"
> = {
  vi: "catalog.lang.vi",
  en: "catalog.lang.en",
  zh: "catalog.lang.zh",
}

export function NovelHeader({ novel, actionsSlot }: NovelHeaderProps) {
  const primaryGenre = novel.genres[0]
  const originalLangAttr = novel.sourceLang === "zh" ? "zh-Hans" : novel.sourceLang
  const formattedUpdatedAt = formatDate(novel.updatedAt, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  })

  const formattedChapters = formatNumber(novel.chapterCount)
  const formattedFavorites = formatNumber(novel.favoriteCount)
  const formattedViews = formatNumber(novel.viewCount)
  const formattedRating =
    novel.ratingAvg !== null
      ? formatNumber(novel.ratingAvg, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null

  return (
    <div className="space-y-6">
      <nav
        aria-label={t("catalog.breadcrumbLabel")}
        className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
      >
        <Link href="/" className="transition-colors hover:text-foreground">
          {t("novel.breadcrumbHome")}
        </Link>
        <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
        {primaryGenre ? (
          <>
            <Link
              href={`/the-loai/${primaryGenre.slug}`}
              className="transition-colors hover:text-foreground"
            >
              {primaryGenre.name}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
          </>
        ) : (
          <>
            <Link
              href="/tim-kiem"
              className="transition-colors hover:text-foreground"
            >
              {t("novel.breadcrumbSearch")}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
          </>
        )}
        <span aria-current="page" className="line-clamp-1 font-medium text-foreground">
          {novel.title}
        </span>
      </nav>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
          <div className="flex justify-center md:justify-start">
            <NovelCover
              coverUrl={novel.coverUrl}
              title={novel.title}
              preload
              sizes="(max-width: 768px) 160px, 192px"
              className="h-56 w-40 shrink-0 rounded-lg shadow-sm sm:h-68 sm:w-48"
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {novel.isMature ? <MatureBadge /> : null}
                <Badge
                  variant="outline"
                  className={cn("h-6 px-2.5 text-xs", STATUS_CLASS[novel.status])}
                >
                  {t(STATUS_LABEL_KEY[novel.status])}
                </Badge>
                <Badge variant="secondary" className="h-6 px-2.5 text-xs">
                  {t(LANG_LABEL_KEY[novel.sourceLang])}
                </Badge>
                {novel.hasVietnamese ? (
                  <Badge variant="outline" className="h-6 gap-1 px-2.5 text-xs">
                    <LanguagesIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("catalog.hasVietnamese")}</span>
                  </Badge>
                ) : null}
              </div>

              <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground break-words sm:text-3xl">
                {novel.title}
              </h1>

              {novel.titleOriginal ? (
                <p
                  lang={originalLangAttr}
                  className="font-serif text-sm text-muted-foreground sm:text-base"
                >
                  {novel.titleOriginal}
                </p>
              ) : null}
            </div>

            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <dt className="text-muted-foreground">{t("novel.authorLabel")}:</dt>
                <dd className="font-medium text-foreground">
                  {novel.authorName ? (
                    <Link
                      href={`/tim-kiem?author=${encodeURIComponent(novel.authorName)}`}
                      className="underline-offset-4 transition-colors hover:text-primary hover:underline"
                    >
                      {novel.authorName}
                    </Link>
                  ) : (
                    t("novel.authorUnknown")
                  )}
                </dd>
              </div>

              {novel.uploader ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <dt className="text-muted-foreground">{t("novel.uploaderLabel")}:</dt>
                  <dd className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <Link
                      href={`/u/${novel.uploader.username}`}
                      prefetch={false}
                      className="inline-flex items-center gap-1 underline-offset-4 transition-colors hover:text-primary hover:underline"
                    >
                      <UserIcon aria-hidden="true" className="size-3.5" />
                      <span>{novel.uploader.displayName}</span>
                    </Link>
                    <Badge variant="secondary" className="h-5 px-2 text-[11px]">
                      {t("novel.uploaderRoleBadge")}
                    </Badge>
                  </dd>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                <dt className="text-muted-foreground">{t("novel.genresLabel")}:</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {novel.genres.map((genre) => (
                    <Link
                      key={genre.slug}
                      href={`/the-loai/${genre.slug}`}
                      className="inline-flex min-h-7 items-center rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
                    >
                      {genre.name}
                    </Link>
                  ))}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-background/70 p-3 sm:grid-cols-4">
              <div className="space-y-0.5">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <BookTextIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("novel.chaptersStatLabel")}</span>
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {formattedChapters}
                </p>
              </div>

              <div className="space-y-0.5">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <HeartIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("novel.favoritesStatLabel")}</span>
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {formattedFavorites}
                </p>
              </div>

              <div className="space-y-0.5">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <EyeIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("novel.viewsStatLabel")}</span>
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {formattedViews}
                </p>
              </div>

              <a
                href="#ratings-section"
                className="group block space-y-0.5 rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="flex items-center gap-1 text-xs text-muted-foreground transition-colors group-hover:text-primary">
                  <StarIcon
                    aria-hidden="true"
                    className="size-3.5 fill-current text-warning-text"
                  />
                  <span>{t("novel.ratingStatLabel")}</span>
                </span>
                <span className="block font-semibold text-foreground tabular-nums transition-colors group-hover:text-primary">
                  {formattedRating !== null
                    ? t("novel.ratingSummary", {
                        avg: formattedRating,
                        count: formatNumber(novel.ratingCount),
                      })
                    : t("novel.noRatingsYet")}
                </span>
              </a>
            </div>

            {actionsSlot}

            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarIcon aria-hidden="true" className="size-3.5" />
              <span>
                {t("novel.updatedLabel")}: {formattedUpdatedAt}
              </span>
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="novel-description-heading" className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2
          id="novel-description-heading"
          className="font-heading text-lg font-bold tracking-tight text-foreground sm:text-xl"
        >
          {t("novel.descriptionHeading")}
        </h2>
        <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90 sm:text-base">
          {novel.description ?? t("novel.descriptionEmpty")}
        </p>
      </section>
    </div>
  )
}
