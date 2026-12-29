"use client"

import { getProblemMessage, type ApiProblem } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"

const KNOWN_CODES = new Set<string>(errorCodes)

export class StudioApiError extends Error {
  readonly problem: ApiProblem

  constructor(problem: ApiProblem, formattedMessage: string) {
    super(formattedMessage)
    this.name = "StudioApiError"
    this.problem = problem
  }
}

export function formatStudioProblem(problem: ApiProblem): string {
  if (problem.code === "FORBIDDEN") {
    const base = t("errors.FORBIDDEN")
    if (problem.detail && problem.detail !== base) {
      return problem.detail
    }
    return base
  }
  if (problem.code === "VALIDATION_FAILED" && problem.detail) {
    const base = t("errors.VALIDATION_FAILED")
    if (problem.detail !== base) {
      return problem.detail
    }
  }
  return getProblemMessage(problem)
}

export async function parseStudioProblem(
  response: Response,
  fallbackMessage: string
): Promise<ApiProblem> {
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined
  const retryAfterRaw = response.headers.get("Retry-After")
  const retryAfter =
    retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.ceil(Number(retryAfterRaw))
      : undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const rawCode = typeof record.code === "string" ? record.code : ""
      if (KNOWN_CODES.has(rawCode)) {
        return {
          code: rawCode as ErrorCode,
          detail: typeof record.detail === "string" ? record.detail : undefined,
          reason: typeof record.reason === "string" ? record.reason : undefined,
          retryAfter:
            typeof record.retryAfter === "number" ? record.retryAfter : retryAfter,
          requestId:
            typeof record.requestId === "string"
              ? record.requestId
              : headerRequestId,
        }
      }
    }
  } catch {
    // Non-JSON responses fall back to status code mapping below.
  }

  if (response.status === 401) {
    return { code: "UNAUTHENTICATED", requestId: headerRequestId }
  }
  if (response.status === 403 || response.status === 404) {
    return { code: "FORBIDDEN", requestId: headerRequestId }
  }
  if (response.status === 422) {
    return { code: "CONTENT_BLOCKED", requestId: headerRequestId }
  }
  if (response.status === 429) {
    return { code: "RATE_LIMITED", retryAfter, requestId: headerRequestId }
  }

  return {
    code: response.status >= 500 ? "INTERNAL" : "UNKNOWN",
    detail: fallbackMessage,
    requestId: headerRequestId,
  }
}

/**
 * Fetches JSON (or parses 204 No Content) from same-origin /api/v1 endpoints.
 * Relies on browser credentials + automatic Origin header rather than overriding Origin.
 */
export async function studioRequest<T>(
  input: string,
  init: RequestInit & { fallbackError?: string } = {}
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
    const problem: ApiProblem = { code: "NETWORK" }
    throw new StudioApiError(problem, formatStudioProblem(problem))
  }

  if (!response.ok) {
    const problem = await parseStudioProblem(
      response,
      fallbackError ?? t("common.states.errorTitle")
    )
    throw new StudioApiError(problem, formatStudioProblem(problem))
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}
