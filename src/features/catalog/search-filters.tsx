"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { SlidersHorizontalIcon, XIcon } from "lucide-react"

import { SearchInput } from "@/components/common/search-input"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import {
  MAX_GENRE_FILTERS,
  MAX_SEARCH_QUERY_LENGTH,
  buildCatalogRouteHref,
  countActiveFilters,
} from "@/features/catalog/search-params"
import { SortSelect, type CatalogSort } from "@/features/catalog/sort-select"
import type { Genre } from "@/lib/contracts/catalog"
import type { SearchQuery } from "@/lib/schemas/catalog"

export interface SearchFiltersProps {
  basePath: string
  initialQuery: SearchQuery
  genres: readonly Genre[]
  lockedGenreSlug?: string
  showSearchInput?: boolean
}

const ALL_VALUE = "__all__"

const STATUS_OPTIONS: ReadonlyArray<{
  value: NonNullable<SearchQuery["status"]>
  labelKey:
    | "catalog.status.ongoing"
    | "catalog.status.completed"
    | "catalog.status.hiatus"
}> = [
  { value: "ongoing", labelKey: "catalog.status.ongoing" },
  { value: "completed", labelKey: "catalog.status.completed" },
  { value: "hiatus", labelKey: "catalog.status.hiatus" },
]

const LANG_OPTIONS: ReadonlyArray<{
  value: NonNullable<SearchQuery["lang"]>
  labelKey: "catalog.lang.vi" | "catalog.lang.en" | "catalog.lang.zh"
}> = [
  { value: "vi", labelKey: "catalog.lang.vi" },
  { value: "en", labelKey: "catalog.lang.en" },
  { value: "zh", labelKey: "catalog.lang.zh" },
]

const MIN_CHAPTER_OPTIONS = [10, 50, 100, 200] as const

export function SearchFilters({
  basePath,
  initialQuery,
  genres,
  lockedGenreSlug,
  showSearchInput = true,
}: SearchFiltersProps) {
  const router = useRouter()
  const [isPending, startTransition] = React.useTransition()
  const [optimisticQuery, setOptimisticQuery] = React.useOptimistic(initialQuery)
  const [mobileOpen, setMobileOpen] = React.useState(false)

  const propQ = initialQuery.q ?? ""
  const [qInput, setQInput] = React.useState(propQ)
  const prevPropQRef = React.useRef(propQ)
  const lastDispatchedQRef = React.useRef(propQ)

  React.useEffect(() => {
    if (propQ !== prevPropQRef.current) {
      prevPropQRef.current = propQ
      if (propQ !== lastDispatchedQRef.current) {
        lastDispatchedQRef.current = propQ
        setQInput(propQ)
      }
    }
  }, [propQ])

  const genreNameMap = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const genre of genres) {
      map.set(genre.slug, genre.name)
    }
    return map
  }, [genres])

  const navigateWithQuery = React.useCallback(
    (nextQuery: Partial<SearchQuery>) => {
      const merged: SearchQuery = {
        ...optimisticQuery,
        ...nextQuery,
        genres: lockedGenreSlug
          ? [lockedGenreSlug]
          : "genres" in nextQuery
            ? nextQuery.genres
            : optimisticQuery.genres,
      }
      const href = buildCatalogRouteHref(basePath, merged, {
        omitGenres: Boolean(lockedGenreSlug),
      })
      startTransition(() => {
        setOptimisticQuery(merged)
        router.replace(href, { scroll: false })
      })
    },
    [basePath, lockedGenreSlug, optimisticQuery, router, setOptimisticQuery]
  )

  const handleSearchTrigger = React.useCallback(
    (trimmedValue: string) => {
      const normalized = trimmedValue.slice(0, MAX_SEARCH_QUERY_LENGTH)
      if (normalized === (optimisticQuery.q ?? "")) return
      lastDispatchedQRef.current = normalized
      navigateWithQuery({ q: normalized || undefined })
    },
    [navigateWithQuery, optimisticQuery.q]
  )

  const handleValueChange = React.useCallback(
    (nextValue: string) => {
      const clipped = nextValue.slice(0, MAX_SEARCH_QUERY_LENGTH)
      setQInput(clipped)
    },
    []
  )

  const handleGenreToggle = (slug: string, checked: boolean) => {
    const current = optimisticQuery.genres ?? []
    let next: string[]
    if (checked) {
      if (current.includes(slug) || current.length >= MAX_GENRE_FILTERS) return
      next = [...current, slug]
    } else {
      next = current.filter((item) => item !== slug)
    }
    navigateWithQuery({ genres: next.length > 0 ? next : undefined })
  }

  const handleClearAll = () => {
    lastDispatchedQRef.current = ""
    setQInput("")
    setMobileOpen(false)
    startTransition(() => {
      setOptimisticQuery({
        limit: optimisticQuery.limit,
        sort: "updated",
        viOnly: false,
        genres: lockedGenreSlug ? [lockedGenreSlug] : undefined,
      })
      router.replace(basePath, { scroll: false })
    })
  }

  const selectedGenres = lockedGenreSlug ? [] : (optimisticQuery.genres ?? [])
  const activeFilterCount = countActiveFilters(optimisticQuery, {
    excludeGenres: Boolean(lockedGenreSlug),
  })

  const renderControls = (scope: "desktop" | "mobile") => {
    const statusId = `filter-status-${scope}`
    const langId = `filter-lang-${scope}`
    const chaptersId = `filter-chapters-${scope}`
    const viOnlyId = `filter-vi-only-${scope}`

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor={statusId} className="text-xs font-medium text-muted-foreground">
              {t("search.statusLabel")}
            </Label>
            <Select
              value={optimisticQuery.status ?? ALL_VALUE}
              onValueChange={(next) =>
                navigateWithQuery({
                  status:
                    next === ALL_VALUE
                      ? undefined
                      : (next as SearchQuery["status"]),
                })
              }
            >
              <SelectTrigger id={statusId} className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_VALUE}>{t("search.statusAll")}</SelectItem>
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={langId} className="text-xs font-medium text-muted-foreground">
              {t("search.langLabel")}
            </Label>
            <Select
              value={optimisticQuery.lang ?? ALL_VALUE}
              onValueChange={(next) =>
                navigateWithQuery({
                  lang:
                    next === ALL_VALUE
                      ? undefined
                      : (next as SearchQuery["lang"]),
                })
              }
            >
              <SelectTrigger id={langId} className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_VALUE}>{t("search.langAll")}</SelectItem>
                {LANG_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={chaptersId} className="text-xs font-medium text-muted-foreground">
              {t("search.minChaptersLabel")}
            </Label>
            <Select
              value={
                optimisticQuery.minChapters && optimisticQuery.minChapters > 0
                  ? String(optimisticQuery.minChapters)
                  : ALL_VALUE
              }
              onValueChange={(next) =>
                navigateWithQuery({
                  minChapters: next === ALL_VALUE ? undefined : Number(next),
                })
              }
            >
              <SelectTrigger id={chaptersId} className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_VALUE}>
                  {t("search.minChaptersAny")}
                </SelectItem>
                {MIN_CHAPTER_OPTIONS.map((count) => (
                  <SelectItem key={count} value={String(count)}>
                    {t("search.minChaptersOption", {
                      count: formatNumber(count),
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
            <div className="space-y-0.5">
              <Label htmlFor={viOnlyId} className="text-sm font-medium">
                {t("search.viOnlyLabel")}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t("search.viOnlyDesc")}
              </p>
            </div>
            <Switch
              id={viOnlyId}
              checked={optimisticQuery.viOnly}
              onCheckedChange={(checked) => navigateWithQuery({ viOnly: checked })}
            />
          </div>
        </div>

        {!lockedGenreSlug && genres.length > 0 ? (
          <fieldset className="space-y-2 rounded-lg border border-border bg-background/60 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <legend className="px-1 text-xs font-medium text-muted-foreground">
                {t("search.genresLabel")}
              </legend>
              <span className="text-xs text-muted-foreground">
                {t("search.genresLimitHint", {
                  count: formatNumber(selectedGenres.length),
                  max: formatNumber(MAX_GENRE_FILTERS),
                })}
              </span>
            </div>

            <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
              {genres.map((genre) => {
                const isChecked = selectedGenres.includes(genre.slug)
                const isDisabled =
                  !isChecked && selectedGenres.length >= MAX_GENRE_FILTERS
                const checkboxId = `genre-${scope}-${genre.slug}`

                return (
                  <label
                    key={genre.slug}
                    htmlFor={checkboxId}
                    className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors hover:bg-muted has-disabled:cursor-not-allowed has-disabled:opacity-50"
                  >
                    <Checkbox
                      id={checkboxId}
                      checked={isChecked}
                      disabled={isDisabled}
                      onCheckedChange={(state) =>
                        handleGenreToggle(genre.slug, state === true)
                      }
                    />
                    <span className="truncate">{genre.name}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        ) : null}
      </div>
    )
  }

  type ActiveChip =
    | { key: "q"; label: string }
    | { key: "author"; label: string }
    | { key: "status"; label: string }
    | { key: "lang"; label: string }
    | { key: "viOnly"; label: string }
    | { key: "minChapters"; label: string }
    | { key: `genre-${string}`; label: string; slug: string }

  const activeChips: ActiveChip[] = []

  if (optimisticQuery.q) {
    activeChips.push({
      key: "q",
      label: t("search.chipQuery", { value: optimisticQuery.q }),
    })
  }

  if (optimisticQuery.author) {
    activeChips.push({
      key: "author",
      label: t("search.chipAuthor", { value: optimisticQuery.author }),
    })
  }

  for (const slug of selectedGenres) {
    const genreLabel = genreNameMap.get(slug) ?? slug
    activeChips.push({
      key: `genre-${slug}`,
      slug,
      label: t("search.chipGenre", { value: genreLabel }),
    })
  }

  if (optimisticQuery.status) {
    activeChips.push({
      key: "status",
      label: t("search.chipStatus", {
        value: t(`catalog.status.${optimisticQuery.status}`),
      }),
    })
  }

  if (optimisticQuery.lang) {
    activeChips.push({
      key: "lang",
      label: t("search.chipLang", {
        value: t(`catalog.lang.${optimisticQuery.lang}`),
      }),
    })
  }

  if (optimisticQuery.viOnly) {
    activeChips.push({
      key: "viOnly",
      label: t("search.chipViOnly"),
    })
  }

  if (optimisticQuery.minChapters && optimisticQuery.minChapters > 0) {
    activeChips.push({
      key: "minChapters",
      label: t("search.chipMinChapters", {
        count: formatNumber(optimisticQuery.minChapters),
      }),
    })
  }

  const handleRemoveChip = (chip: ActiveChip) => {
    switch (chip.key) {
      case "q":
        lastDispatchedQRef.current = ""
        setQInput("")
        navigateWithQuery({ q: undefined })
        break
      case "author":
        navigateWithQuery({ author: undefined })
        break
      case "status":
        navigateWithQuery({ status: undefined })
        break
      case "lang":
        navigateWithQuery({ lang: undefined })
        break
      case "viOnly":
        navigateWithQuery({ viOnly: false })
        break
      case "minChapters":
        navigateWithQuery({ minChapters: undefined })
        break
      default:
        handleGenreToggle(chip.slug, false)
        break
    }
  }

  return (
    <div
      aria-busy={isPending || undefined}
      className="space-y-4 rounded-xl border border-border bg-card/60 p-4"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {showSearchInput ? (
          <div className="min-w-0 flex-1">
            <SearchInput
              value={qInput}
              onValueChange={handleValueChange}
              onSearch={handleSearchTrigger}
              onSubmitQuery={handleSearchTrigger}
              maxLength={MAX_SEARCH_QUERY_LENGTH}
              debounceMs={300}
              minChars={2}
              label={t("search.queryLabel")}
              placeholder={t("search.queryPlaceholder")}
            />
          </div>
        ) : (
          <div className="text-sm font-medium text-foreground">
            {t("search.filtersHeading")}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
          <SortSelect
            value={optimisticQuery.sort}
            onValueChange={(sort: CatalogSort) => navigateWithQuery({ sort })}
          />

          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 md:hidden"
              >
                <SlidersHorizontalIcon aria-hidden="true" className="size-4" />
                <span>{t("search.openFiltersMobile")}</span>
                {activeFilterCount > 0 ? (
                  <Badge variant="secondary" className="ml-0.5 px-1.5">
                    {formatNumber(activeFilterCount)}
                  </Badge>
                ) : null}
              </Button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              className="max-h-[85vh] overflow-y-auto rounded-t-2xl"
            >
              <SheetHeader>
                <SheetTitle>{t("search.mobileFiltersTitle")}</SheetTitle>
                <SheetDescription>
                  {t("search.mobileFiltersDesc")}
                </SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-2">{renderControls("mobile")}</div>
              <SheetFooter className="flex-row items-center justify-between border-t border-border pt-3">
                {activeFilterCount > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearAll}
                  >
                    {t("common.actions.clearFilters")}
                  </Button>
                ) : (
                  <span />
                )}
                <SheetClose asChild>
                  <Button type="button" variant="primary" size="sm">
                    {t("search.applyFilters")}
                  </Button>
                </SheetClose>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      <div className="hidden md:block">{renderControls("desktop")}</div>

      {activeChips.length > 0 || isPending ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/80 pt-3">
          <span className="sr-only">{t("search.activeFiltersLabel")}</span>
          {activeChips.map((chip) => (
            <Button
              key={chip.key}
              type="button"
              variant="secondary"
              size="xs"
              aria-label={t("search.removeFilter", { label: chip.label })}
              onClick={() => handleRemoveChip(chip)}
              className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
            >
              <span className="max-w-48 truncate">{chip.label}</span>
              <XIcon aria-hidden="true" className="size-3" />
            </Button>
          ))}

          {activeChips.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleClearAll}
              className="h-7 text-xs"
            >
              {t("common.actions.clearFilters")}
            </Button>
          ) : null}

          {isPending ? (
            <span
              role="status"
              aria-live="polite"
              className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Spinner size="sm" label={t("search.updatingResults")} />
              <span>{t("search.updatingResults")}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
