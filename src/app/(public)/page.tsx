import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRightIcon, CompassIcon, HelpCircleIcon, SparklesIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { HomeSectionSkeleton } from "@/features/catalog/catalog-skeletons"
import { ContinueReadingRail } from "@/features/catalog/continue-reading-rail"
import { NovelRail } from "@/features/catalog/novel-rail"
import { getRankings, listGenres, searchNovels } from "@/server/services/catalog"

export const metadata: Metadata = {
  title: t("home.metaTitle"),
  description: t("home.metaDescription"),
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: `${t("home.metaTitle")} | ${t("app.name")}`,
    description: t("home.metaDescription"),
    type: "website",
  },
}

async function HomeCatalogSections() {
  const [featured, updatedPage, views7d, trending, genres] = await Promise.all([
    getRankings("featured", 6),
    searchNovels({ sort: "updated", limit: 6, viOnly: false }),
    getRankings("views7d", 6),
    getRankings("trending", 6),
    listGenres(),
  ])

  const genreNames = Object.fromEntries(
    genres.map((genre) => [genre.slug, genre.name])
  )

  return (
    <div className="space-y-12">
      {/* TODO: Thêm Banner thông báo hệ thống khi service/API cấu hình site sẵn sàng. */}
      <NovelRail
        id="home-featured"
        title={t("home.featuredTitle")}
        subtitle={t("home.featuredSubtitle")}
        viewAllHref="/tim-kiem?sort=trending"
        novels={featured}
        genreNames={genreNames}
        cardVariant="featured"
        preloadFirstCount={3}
      />

      <NovelRail
        id="home-updated"
        title={t("home.updatedTitle")}
        subtitle={t("home.updatedSubtitle")}
        viewAllHref="/tim-kiem?sort=updated"
        novels={updatedPage.items}
        genreNames={genreNames}
      />

      <NovelRail
        id="home-views7d"
        title={t("home.views7dTitle")}
        subtitle={t("home.views7dSubtitle")}
        viewAllHref="/tim-kiem?sort=views"
        novels={views7d}
        genreNames={genreNames}
        cardVariant="compact"
      />

      <NovelRail
        id="home-trending"
        title={t("home.trendingTitle")}
        subtitle={t("home.trendingSubtitle")}
        viewAllHref="/tim-kiem?sort=trending"
        novels={trending}
        genreNames={genreNames}
        cardVariant="compact"
      />

      {genres.length > 0 ? (
        <section aria-labelledby="home-genres-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <h2
                id="home-genres-heading"
                className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl"
              >
                {t("home.genresTitle")}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t("home.genresSubtitle")}
              </p>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/tim-kiem">
                <span>{t("home.viewAll")}</span>
                <ArrowRightIcon aria-hidden="true" className="size-4" />
              </Link>
            </Button>
          </div>

          <ul className="flex flex-wrap gap-2">
            {genres.map((genre) => (
              <li key={genre.slug}>
                <Link
                  href={`/the-loai/${genre.slug}`}
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent hover:text-accent-foreground"
                >
                  {genre.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function HomeCatalogFallback() {
  return (
    <div className="space-y-12">
      <HomeSectionSkeleton count={3} />
      <HomeSectionSkeleton count={6} />
      <HomeSectionSkeleton count={6} />
    </div>
  )
}

export default function HomePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:py-10">
      <section
        aria-labelledby="home-hero-heading"
        className="rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
      >
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
            <SparklesIcon aria-hidden="true" className="size-3.5" />
            <span>{t("home.heroEyebrow")}</span>
          </div>

          <h1
            id="home-hero-heading"
            className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-4xl"
          >
            {t("home.heroTitle")}
          </h1>

          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            {t("home.heroDescription")}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="primary" size="lg">
              <Link href="/tim-kiem">
                <CompassIcon aria-hidden="true" className="size-4" />
                <span>{t("home.heroExploreCta")}</span>
              </Link>
            </Button>

            <Button asChild variant="outline" size="lg">
              <Link href="/tro-giup">
                <HelpCircleIcon aria-hidden="true" className="size-4" />
                <span>{t("home.heroHelpCta")}</span>
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <ContinueReadingRail />

      <Suspense fallback={<HomeCatalogFallback />}>
        <HomeCatalogSections />
      </Suspense>
    </div>
  )
}
