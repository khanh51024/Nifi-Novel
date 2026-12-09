import {
  genreSlugSchema,
  novelStatusSchema,
  sourceLangSchema,
} from "@/lib/contracts/catalog"
import { searchQuerySchema, type SearchQuery } from "@/lib/schemas/catalog"

export type RawSearchParams = Record<string, string | string[] | undefined>

export const MAX_GENRE_FILTERS = 10
export const MAX_SEARCH_QUERY_LENGTH = 200
export const DEFAULT_CATALOG_LIMIT = 20

const sortSchema = searchQuerySchema.shape.sort

function firstString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value
  if (Array.isArray(value)) return value[0]
  return undefined
}

function parseGenreList(rawValue: string | string[] | undefined): string[] {
  const parts = Array.isArray(rawValue)
    ? rawValue.flatMap((entry) => entry.split(","))
    : typeof rawValue === "string"
      ? rawValue.split(",")
      : []

  const seen = new Set<string>()
  const valid: string[] = []
  for (const part of parts) {
    const trimmed = part.trim()
    if (!trimmed || seen.has(trimmed)) continue
    if (genreSlugSchema.safeParse(trimmed).success) {
      seen.add(trimmed)
      valid.push(trimmed)
      if (valid.length >= MAX_GENRE_FILTERS) break
    }
  }
  return valid
}

function parseMinChapters(rawValue: string | undefined): number | undefined {
  if (!rawValue || !/^\d+$/.test(rawValue)) return undefined
  const parsed = Number(rawValue)
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2_147_483_647) {
    return undefined
  }
  return parsed
}

function parseLimit(rawValue: string | undefined): number {
  if (!rawValue || !/^\d+$/.test(rawValue)) return DEFAULT_CATALOG_LIMIT
  const parsed = Number(rawValue)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
    return DEFAULT_CATALOG_LIMIT
  }
  return parsed
}

/**
 * Normalizes untrusted URL searchParams into a valid SearchQuery without throwing on malformed values.
 */
export function parseSearchQueryParams(
  raw: RawSearchParams,
  options?: { lockedGenreSlug?: string }
): SearchQuery {
  const qRaw = firstString(raw.q)?.trim()
  const q = qRaw ? qRaw.slice(0, MAX_SEARCH_QUERY_LENGTH) : undefined

  const authorRaw = firstString(raw.author)?.trim()
  const author = authorRaw
    ? authorRaw.slice(0, MAX_SEARCH_QUERY_LENGTH)
    : undefined

  const genres = options?.lockedGenreSlug
    ? [options.lockedGenreSlug]
    : parseGenreList(raw.genres)

  const statusParsed = novelStatusSchema.safeParse(firstString(raw.status))
  const langParsed = sourceLangSchema.safeParse(firstString(raw.lang))
  const sortParsed = sortSchema.safeParse(firstString(raw.sort))
  const viRaw = firstString(raw.viOnly)
  const viOnly = viRaw === "true" || viRaw === "1"
  const minChapters = parseMinChapters(firstString(raw.minChapters))
  const limit = parseLimit(firstString(raw.limit))

  return searchQuerySchema.parse({
    q,
    genres: genres.length > 0 ? genres.join(",") : undefined,
    status: statusParsed.success ? statusParsed.data : undefined,
    lang: langParsed.success ? langParsed.data : undefined,
    viOnly: viOnly ? "true" : "false",
    minChapters,
    author,
    sort: sortParsed.success ? sortParsed.data : "updated",
    limit,
  })
}

export function serializeSearchQueryParams(
  query: Partial<SearchQuery>,
  options?: {
    omitGenres?: boolean
    includeDefaults?: boolean
    cursor?: string | null
  }
): URLSearchParams {
  const params = new URLSearchParams()
  const trimmedQ = query.q?.trim()
  if (trimmedQ) {
    params.set("q", trimmedQ.slice(0, MAX_SEARCH_QUERY_LENGTH))
  }

  if (!options?.omitGenres && query.genres && query.genres.length > 0) {
    params.set("genres", query.genres.slice(0, MAX_GENRE_FILTERS).join(","))
  }

  if (query.status) {
    params.set("status", query.status)
  }

  if (query.lang) {
    params.set("lang", query.lang)
  }

  if (query.viOnly) {
    params.set("viOnly", "true")
  } else if (options?.includeDefaults) {
    params.set("viOnly", "false")
  }

  if (query.minChapters !== undefined && query.minChapters > 0) {
    params.set("minChapters", String(query.minChapters))
  }

  const trimmedAuthor = query.author?.trim()
  if (trimmedAuthor) {
    params.set("author", trimmedAuthor.slice(0, MAX_SEARCH_QUERY_LENGTH))
  }

  if (query.sort && (query.sort !== "updated" || options?.includeDefaults)) {
    params.set("sort", query.sort)
  }

  if (
    query.limit !== undefined &&
    (query.limit !== DEFAULT_CATALOG_LIMIT || options?.includeDefaults)
  ) {
    params.set("limit", String(query.limit))
  }

  if (options?.cursor) {
    params.set("cursor", options.cursor)
  }

  return params
}

export function buildCatalogRouteHref(
  basePath: string,
  query: Partial<SearchQuery>,
  options?: { omitGenres?: boolean }
): string {
  const params = serializeSearchQueryParams(query, {
    omitGenres: options?.omitGenres,
  })
  const qs = params.toString()
  return qs ? `${basePath}?${qs}` : basePath
}

export function countActiveFilters(
  query: SearchQuery,
  options?: { excludeGenres?: boolean }
): number {
  let count = 0
  if (query.q) count += 1
  if (query.author) count += 1
  if (!options?.excludeGenres && query.genres && query.genres.length > 0) {
    count += query.genres.length
  }
  if (query.status) count += 1
  if (query.lang) count += 1
  if (query.viOnly) count += 1
  if (query.minChapters !== undefined && query.minChapters > 0) count += 1
  return count
}
