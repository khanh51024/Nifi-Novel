import { rankingTypeSchema, type RankingType } from "@/lib/contracts/catalog"

export type RawSearchParams = Record<string, string | string[] | undefined>

export const DEFAULT_RANKING_TYPE: RankingType = "trending"
export const RANKINGS_LIMIT = 20

export interface RankingTypeOption {
  value: RankingType
  labelKey:
    | "rankings.types.trending.label"
    | "rankings.types.views7d.label"
    | "rankings.types.favorites.label"
    | "rankings.types.rating.label"
    | "rankings.types.featured.label"
  descKey:
    | "rankings.types.trending.description"
    | "rankings.types.views7d.description"
    | "rankings.types.favorites.description"
    | "rankings.types.rating.description"
    | "rankings.types.featured.description"
}

export const RANKING_TYPE_OPTIONS: readonly RankingTypeOption[] = [
  {
    value: "trending",
    labelKey: "rankings.types.trending.label",
    descKey: "rankings.types.trending.description",
  },
  {
    value: "views7d",
    labelKey: "rankings.types.views7d.label",
    descKey: "rankings.types.views7d.description",
  },
  {
    value: "favorites",
    labelKey: "rankings.types.favorites.label",
    descKey: "rankings.types.favorites.description",
  },
  {
    value: "rating",
    labelKey: "rankings.types.rating.label",
    descKey: "rankings.types.rating.description",
  },
  {
    value: "featured",
    labelKey: "rankings.types.featured.label",
    descKey: "rankings.types.featured.description",
  },
] as const

function firstString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value
  if (Array.isArray(value)) return value[0]
  return undefined
}

/**
 * Normalizes untrusted ?type= query param into a valid RankingType, falling back to "trending".
 */
export function parseRankingType(raw: RawSearchParams): RankingType {
  const parsed = rankingTypeSchema.safeParse(firstString(raw.type))
  return parsed.success ? parsed.data : DEFAULT_RANKING_TYPE
}

export function buildRankingsHref(type: RankingType): string {
  return type === DEFAULT_RANKING_TYPE ? "/xep-hang" : `/xep-hang?type=${type}`
}

export function getRankingTypeOption(type: RankingType): RankingTypeOption {
  return (
    RANKING_TYPE_OPTIONS.find((option) => option.value === type) ??
    RANKING_TYPE_OPTIONS[0]
  )
}
