import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { SearchXIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { CatalogGridSkeleton } from "@/features/catalog/catalog-skeletons"
import { InfiniteNovelList } from "@/features/catalog/infinite-novel-list"
import { NovelRail } from "@/features/catalog/novel-rail"
import { SearchFilters } from "@/features/catalog/search-filters"
import {
  countActiveFilters,
  parseSearchQueryParams,
} from "@/features/catalog/search-params"
import { getRankings, listGenres, searchNovels } from "@/server/services/catalog"

export async function generateMetadata({
  searchParams,
}: PageProps<"/tim-kiem">): Promise<Metadata> {
  const raw = await searchParams
  const query = parseSearchQueryParams(raw)
  const hasQuery = Boolean(query.q)
  const hasParams = hasQuery || countActiveFilters(query) > 0 || query.sort !== "updated"

  const title = query.q
    ? t("search.metaTitleWithQuery", { query: query.q })
    : t("search.metaTitle")

  return {
    title,
    description: t("search.metaDescription"),
    alternates: {
      canonical: "/tim-kiem",
    },
    openGraph: {
      title: `${title} | ${t("app.name")}`,
      description: t("search.metaDescription"),
      type: "website",
    },
    robots: hasParams
      ? {
          index: false,
          follow: true,
        }
      : undefined,
  }
}

async function SearchResultsContent({
  searchParams,
}: {
  searchParams: PageProps<"/tim-kiem">["searchParams"]
}) {
  const raw = await searchParams
  const query = parseSearchQueryParams(raw)

  const [pageResult, genres] = await Promise.all([
    searchNovels(query),
    listGenres(),
  ])

  const genreNames = Object.fromEntries(
    genres.map((genre) => [genre.slug, genre.name])
  )

  const activeFilterSummary: string[] = []
  if (query.q) activeFilterSummary.push(t("search.chipQuery", { value: query.q }))
  if (query.author) {
    activeFilterSummary.push(t("search.chipAuthor", { value: query.author }))
  }
  for (const slug of query.genres ?? []) {
    activeFilterSummary.push(
      t("search.chipGenre", { value: genreNames[slug] ?? slug })
    )
  }
  if (query.status) {
    activeFilterSummary.push(
      t("search.chipStatus", { value: t(`catalog.status.${query.status}`) })
    )
  }
  if (query.lang) {
    activeFilterSummary.push(
      t("search.chipLang", { value: t(`catalog.lang.${query.lang}`) })
    )
  }
  if (query.viOnly) {
    activeFilterSummary.push(t("search.chipViOnly"))
  }
  if (query.minChapters && query.minChapters > 0) {
    activeFilterSummary.push(
      t("search.chipMinChapters", { count: formatNumber(query.minChapters) })
    )
  }

  const suggestedFeatured =
    pageResult.items.length === 0 ? await getRankings("featured", 3) : []

  return (
    <div className="space-y-6">
      <SearchFilters
        basePath="/tim-kiem"
        initialQuery={query}
        genres={genres}
        showSearchInput
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {activeFilterSummary.length > 0
            ? t("search.resultCountFiltered", {
                count: formatNumber(pageResult.items.length),
              })
            : t("search.resultCount", {
                count: formatNumber(pageResult.items.length),
              })}
        </p>
      </div>

      {pageResult.items.length > 0 ? (
        <InfiniteNovelList
          initialPage={pageResult}
          query={query}
          genreNames={genreNames}
        />
      ) : (
        <div className="space-y-8">
          <EmptyState
            icon={<SearchXIcon className="size-5" />}
            title={t("search.emptyTitle")}
            description={
              activeFilterSummary.length > 0
                ? t("search.emptyDescWithFilters", {
                    filters: activeFilterSummary.join(", "),
                  })
                : t("search.emptyDescDefault")
            }
            action={
              activeFilterSummary.length > 0 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/tim-kiem">{t("common.actions.clearFilters")}</Link>
                </Button>
              ) : (
                <Button asChild variant="primary" size="sm">
                  <Link href="/">{t("common.actions.backHome")}</Link>
                </Button>
              )
            }
          />

          <NovelRail
            id="search-empty-suggested"
            title={t("search.suggestedTitle")}
            novels={suggestedFeatured}
            genreNames={genreNames}
          />
        </div>
      )}
    </div>
  )
}

function SearchResultsFallback() {
  return (
    <div className="space-y-6">
      <div
        aria-hidden="true"
        className="h-36 animate-pulse rounded-xl border border-border bg-card/60 motion-reduce:animate-none"
      />
      <CatalogGridSkeleton count={6} />
    </div>
  )
}

export default function SearchPage({ searchParams }: PageProps<"/tim-kiem">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="space-y-1.5">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("search.pageTitle")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {t("search.pageDescription")}
        </p>
      </header>

      <Suspense fallback={<SearchResultsFallback />}>
        <SearchResultsContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}
