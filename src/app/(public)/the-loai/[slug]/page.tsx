import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRightIcon, FolderOpenIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  CatalogGridSkeleton,
  GenrePageSkeleton,
} from "@/features/catalog/catalog-skeletons"
import { InfiniteNovelList } from "@/features/catalog/infinite-novel-list"
import { SearchFilters } from "@/features/catalog/search-filters"
import {
  countActiveFilters,
  parseSearchQueryParams,
} from "@/features/catalog/search-params"
import type { Genre } from "@/lib/contracts/catalog"
import { PLACEHOLDER_SLUG, withStaticParamsFallback } from "@/lib/utils/static-params"
import { getGenre, listGenres, searchNovels } from "@/server/services/catalog"

export async function generateStaticParams() {
  const genres = await listGenres()
  return withStaticParamsFallback(
    genres.map((genre) => ({ slug: genre.slug })),
    { slug: PLACEHOLDER_SLUG }
  )
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/the-loai/[slug]">): Promise<Metadata> {
  const [{ slug }, rawSearch] = await Promise.all([params, searchParams])
  const genre = await getGenre(slug)

  if (!genre) {
    return {
      title: t("catalog.genreNotFoundMetaTitle"),
      description: t("catalog.genreNotFoundMetaDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  const query = parseSearchQueryParams(rawSearch, { lockedGenreSlug: slug })
  const hasSubFilters =
    countActiveFilters(query, { excludeGenres: true }) > 0 ||
    query.sort !== "updated"
  const description =
    genre.description ?? t("catalog.genreDefaultDesc", { name: genre.name })

  return {
    title: genre.name,
    description,
    alternates: {
      canonical: `/the-loai/${genre.slug}`,
    },
    openGraph: {
      title: `${genre.name} | ${t("app.name")}`,
      description,
      type: "website",
    },
    robots: hasSubFilters
      ? {
          index: false,
          follow: true,
        }
      : undefined,
  }
}

async function GenreNovelsSection({
  genre,
  genres,
  rawSearch,
}: {
  genre: Genre
  genres: readonly Genre[]
  rawSearch: Awaited<PageProps<"/the-loai/[slug]">["searchParams"]>
}) {
  const query = parseSearchQueryParams(rawSearch, { lockedGenreSlug: genre.slug })
  const pageResult = await searchNovels(query)

  const genreNames = Object.fromEntries(
    genres.map((item) => [item.slug, item.name])
  )

  const hasSubFilters = countActiveFilters(query, { excludeGenres: true }) > 0
  const basePath = `/the-loai/${genre.slug}`

  return (
    <>
      <SearchFilters
        basePath={basePath}
        initialQuery={query}
        genres={genres}
        lockedGenreSlug={genre.slug}
        showSearchInput={false}
      />

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {hasSubFilters
          ? t("search.resultCountFiltered", {
              count: formatNumber(pageResult.items.length),
            })
          : t("search.resultCount", {
              count: formatNumber(pageResult.items.length),
            })}
      </p>

      {pageResult.items.length > 0 ? (
        <InfiniteNovelList
          initialPage={pageResult}
          query={query}
          genreNames={genreNames}
        />
      ) : (
        <EmptyState
          icon={<FolderOpenIcon className="size-5" />}
          title={t("search.emptyTitle")}
          description={t("search.emptyDescDefault")}
          action={
            hasSubFilters ? (
              <Button asChild variant="outline" size="sm">
                <Link href={basePath}>{t("common.actions.clearFilters")}</Link>
              </Button>
            ) : (
              <Button asChild variant="primary" size="sm">
                <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
              </Button>
            )
          }
        />
      )}
    </>
  )
}

function GenreNovelsFallback() {
  return (
    <div className="space-y-6">
      <div
        aria-hidden="true"
        className="h-32 animate-pulse rounded-xl border border-border bg-card/60 motion-reduce:animate-none"
      />
      <CatalogGridSkeleton count={6} />
    </div>
  )
}

async function GenreRouteContent({
  params,
  searchParams,
}: {
  params: PageProps<"/the-loai/[slug]">["params"]
  searchParams: PageProps<"/the-loai/[slug]">["searchParams"]
}) {
  const [{ slug }, rawSearch] = await Promise.all([params, searchParams])
  const [genre, genres] = await Promise.all([getGenre(slug), listGenres()])

  if (!genre) {
    notFound()
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <nav aria-label={t("catalog.breadcrumbLabel")} className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/" className="transition-colors hover:text-foreground">
          {t("catalog.genreBreadcrumbHome")}
        </Link>
        <ChevronRightIcon aria-hidden="true" className="size-3.5" />
        <Link href="/tim-kiem" className="transition-colors hover:text-foreground">
          {t("search.genresLabel")}
        </Link>
        <ChevronRightIcon aria-hidden="true" className="size-3.5" />
        <span aria-current="page" className="font-medium text-foreground">
          {genre.name}
        </span>
      </nav>

      <header className="space-y-2">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("catalog.genreCountTitle", { name: genre.name })}
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground sm:text-base">
          {genre.description ?? t("catalog.genreDefaultDesc", { name: genre.name })}
        </p>
      </header>

      {genres.length > 1 ? (
        <nav aria-label={t("catalog.genreAllGenresLabel")}>
          <ul className="flex flex-wrap gap-2">
            {genres.map((item) => {
              const isCurrent = item.slug === genre.slug
              return (
                <li key={item.slug}>
                  <Link
                    href={`/the-loai/${item.slug}`}
                    aria-current={isCurrent ? "page" : undefined}
                    className={
                      isCurrent
                        ? "inline-flex min-h-8 items-center rounded-full border border-primary bg-primary px-3 py-1 text-xs font-medium text-primary-foreground sm:text-sm"
                        : "inline-flex min-h-8 items-center rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-muted sm:text-sm"
                    }
                  >
                    {item.name}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
      ) : null}

      <Suspense fallback={<GenreNovelsFallback />}>
        <GenreNovelsSection
          genre={genre}
          genres={genres}
          rawSearch={rawSearch}
        />
      </Suspense>
    </div>
  )
}

export default function GenrePage({
  params,
  searchParams,
}: PageProps<"/the-loai/[slug]">) {
  return (
    <Suspense fallback={<GenrePageSkeleton />}>
      <GenreRouteContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}
