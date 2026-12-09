import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { TrophyIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { NovelGrid } from "@/features/catalog/novel-grid"
import {
  getRankingTypeOption,
  parseRankingType,
  RANKINGS_LIMIT,
  type RawSearchParams,
} from "@/features/rankings/ranking-params"
import { RankingTypeNav } from "@/features/rankings/ranking-type-nav"
import { RankingsContentSkeleton } from "@/features/rankings/rankings-skeletons"
import { getRankings, listGenres } from "@/server/services/catalog"

export const metadata: Metadata = {
  title: t("rankings.metaTitle"),
  description: t("rankings.metaDescription"),
  alternates: {
    canonical: "/xep-hang",
  },
  openGraph: {
    title: `${t("rankings.metaTitle")} | ${t("app.name")}`,
    description: t("rankings.metaDescription"),
    type: "website",
  },
}

async function RankingsContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>
}) {
  const raw = await searchParams
  const activeType = parseRankingType(raw)
  const activeOption = getRankingTypeOption(activeType)

  const [novels, genres] = await Promise.all([
    getRankings(activeType, RANKINGS_LIMIT),
    listGenres(),
  ])

  const genreNames = Object.fromEntries(
    genres.map((genre) => [genre.slug, genre.name])
  )
  const typeLabel = t(activeOption.labelKey)

  return (
    <div className="space-y-6">
      <RankingTypeNav activeType={activeType} />

      <div aria-live="polite" className="space-y-1">
        <p className="text-sm text-foreground">{t(activeOption.descKey)}</p>
        {novels.length > 0 ? (
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t("rankings.resultCount", {
              count: formatNumber(novels.length),
              type: typeLabel,
            })}
          </p>
        ) : null}
      </div>

      {novels.length > 0 ? (
        <NovelGrid
          novels={novels}
          genreNames={genreNames}
          ranked
          preloadFirstCount={3}
        />
      ) : (
        <EmptyState
          icon={<TrophyIcon className="size-5" />}
          title={t("rankings.emptyTitle")}
          description={
            activeType === "featured"
              ? t("rankings.emptyDescFeatured")
              : t("rankings.emptyDescDefault", { type: typeLabel })
          }
          action={
            activeType !== "trending" ? (
              <Button asChild variant="primary" size="sm">
                <Link href="/xep-hang">{t("rankings.backToTrending")}</Link>
              </Button>
            ) : (
              <Button asChild variant="primary" size="sm">
                <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
              </Button>
            )
          }
          secondaryAction={
            activeType !== "trending" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  )
}

export default function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="space-y-1.5">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("rankings.pageTitle")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {t("rankings.pageDescription")}
        </p>
      </header>

      <Suspense fallback={<RankingsContentSkeleton />}>
        <RankingsContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}
