"use client"

import { getProblemMessage, type ApiProblem } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"

const KNOWN_CODES = new Set<string>(errorCodes)

export interface CommunityProblem extends ApiProblem {
  status: number
  type?: string
  mutedUntil?: string
}

export class CommunityApiError extends Error {
  readonly problem: CommunityProblem

  constructor(problem: CommunityProblem, formattedMessage: string) {
    super(formattedMessage)
    this.name = "CommunityApiError"
    this.problem = problem
  }
}

const MUTED_UNTIL_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
})

export function formatMutedUntil(raw: string): string | null {
  const ms = Date.parse(raw)
  if (!Number.isFinite(ms)) return null
  return MUTED_UNTIL_FORMATTER.format(new Date(ms))
}

export function formatCommunityProblem(
  problem: CommunityProblem,
  options?: { conflictMessage?: string }
): string {
  if (problem.status === 409 && options?.conflictMessage) {
    return options.conflictMessage
  }

  if (problem.code === "CONTENT_BLOCKED") {
    return t("errors.CONTENT_BLOCKED", {
      reason: problem.reason ?? problem.detail ?? t("common.states.errorTitle"),
    })
  }

  if (problem.code === "FORBIDDEN") {
    if (problem.mutedUntil) {
      const formatted = formatMutedUntil(problem.mutedUntil)
      if (formatted) {
        return t("comments.errors.mutedUntil", { until: formatted })
      }
    }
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

export async function parseCommunityProblem(
  response: Response,
  fallbackMessage: string
): Promise<CommunityProblem> {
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
          status: response.status,
          code: rawCode as ErrorCode,
          type: typeof record.type === "string" ? record.type : undefined,
          detail: typeof record.detail === "string" ? record.detail : undefined,
          reason: typeof record.reason === "string" ? record.reason : undefined,
          mutedUntil:
            typeof record.mutedUntil === "string"
              ? record.mutedUntil
              : undefined,
          retryAfter:
            typeof record.retryAfter === "number"
              ? record.retryAfter
              : retryAfter,
          requestId:
            typeof record.requestId === "string"
              ? record.requestId
              : headerRequestId,
        }
      }
    }
  } catch {
    // Non-JSON responses fall back to HTTP status mapping below.
  }

  if (response.status === 401) {
    return {
      status: 401,
      code: "UNAUTHENTICATED",
      requestId: headerRequestId,
    }
  }
  if (response.status === 403 || response.status === 404) {
    return {
      status: response.status,
      code: "FORBIDDEN",
      requestId: headerRequestId,
    }
  }
  if (response.status === 422) {
    return {
      status: 422,
      code: "CONTENT_BLOCKED",
      requestId: headerRequestId,
    }
  }
  if (response.status === 429) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      retryAfter,
      requestId: headerRequestId,
    }
  }

  return {
    status: response.status,
    code: response.status >= 500 ? "INTERNAL" : "UNKNOWN",
    detail: fallbackMessage,
    requestId: headerRequestId,
  }
}
