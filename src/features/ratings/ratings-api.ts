"use client"

import { getProblemMessage } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import {
  CommunityApiError,
  formatMutedUntil,
  parseCommunityProblem,
  type CommunityProblem,
} from "@/features/reports/problem"
import {
  ratingPageSchema,
  ratingSchema,
  type Rating,
  type RatingPage,
} from "@/lib/contracts/rating"
import { ratingInputSchema, type RatingInput } from "@/lib/schemas/rating"

export function formatRatingProblem(
  problem: CommunityProblem,
  fallbackMessage?: string
): string {
  if (problem.status === 404) {
    return t("ratings.errors.novelUnavailable")
  }

  if (problem.status === 403) {
    if (problem.mutedUntil) {
      if (problem.mutedUntil === "infinity") {
        return t("ratings.errors.mutedIndefinitely")
      }
      const formatted = formatMutedUntil(problem.mutedUntil)
      if (formatted) {
        return t("ratings.errors.mutedUntil", { until: formatted })
      }
      return problem.detail ?? t("ratings.errors.mutedFallback")
    }
    const base = t("errors.FORBIDDEN")
    if (problem.detail && problem.detail !== base) {
      return problem.detail
    }
    return base
  }

  if (problem.status === 422 || problem.code === "CONTENT_BLOCKED") {
    return (
      problem.reason ??
      problem.detail ??
      t("ratings.errors.contentBlocked")
    )
  }

  if (problem.status === 400 || problem.code === "VALIDATION_FAILED") {
    const base = t("errors.VALIDATION_FAILED")
    if (problem.detail && problem.detail !== base) {
      return problem.detail
    }
    return base
  }

  if (problem.status === 429 || problem.code === "RATE_LIMITED") {
    if (problem.retryAfter && problem.retryAfter > 0) {
      return t("ratings.errors.rateLimitedWithRetry", {
        seconds: formatNumber(problem.retryAfter),
      })
    }
    return t("ratings.errors.rateLimited")
  }

  if (problem.status === 401 || problem.code === "UNAUTHENTICATED") {
    return t("errors.UNAUTHENTICATED")
  }

  const fromProblem = getProblemMessage(problem)
  if (problem.code === "UNKNOWN" && fallbackMessage) {
    return fallbackMessage
  }
  return fromProblem
}

async function requestRatingJson<T>(
  input: string,
  init: RequestInit & { fallbackError: string },
  parse: (raw: unknown) => T
): Promise<T> {
  const { fallbackError, headers, ...rest } = init
  let response: Response

  try {
    response = await fetch(input, {
      ...rest,
      credentials: "same-origin",
      headers,
    })
  } catch {
    throw new CommunityApiError(
      { status: 0, code: "NETWORK" },
      t("errors.NETWORK")
    )
  }

  if (!response.ok) {
    const problem = await parseCommunityProblem(response, fallbackError)
    const message = formatRatingProblem(problem, fallbackError)
    throw new CommunityApiError(problem, message)
  }

  if (response.status === 204) {
    return parse(undefined)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export function shouldRetryRatingQuery(
  failureCount: number,
  error: unknown
): boolean {
  if (failureCount >= 1) return false
  if (error instanceof CommunityApiError) {
    const { status } = error.problem
    return status === 0 || status === 503
  }
  return false
}

export async function fetchRatingsPage(params: {
  slug: string
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<RatingPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 10),
  })
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }

  return requestRatingJson(
    `/api/v1/novels/${encodeURIComponent(params.slug)}/ratings?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("ratings.errors.loadList"),
    },
    (raw) => ratingPageSchema.parse(raw)
  )
}

export async function saveRating(
  slug: string,
  input: RatingInput
): Promise<Rating> {
  const payload = ratingInputSchema.parse(input)

  return requestRatingJson(
    `/api/v1/novels/${encodeURIComponent(slug)}/rating`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      fallbackError: t("ratings.errors.save"),
    },
    (raw) => ratingSchema.parse(raw)
  )
}

export async function deleteRating(slug: string): Promise<void> {
  await requestRatingJson(
    `/api/v1/novels/${encodeURIComponent(slug)}/rating`,
    {
      method: "DELETE",
      fallbackError: t("ratings.errors.delete"),
    },
    () => undefined
  )
}
