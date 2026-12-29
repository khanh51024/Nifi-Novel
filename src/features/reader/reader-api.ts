"use client"

import { getProblemMessage, type ApiProblem } from "@/components/common/notify"
import { formatDate, t } from "@/components/i18n/t"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"

const KNOWN_CODES = new Set<string>(errorCodes)

export function formatVietnamResetTime(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return "00:00"
  return formatDate(parsed, {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

export function formatTranslationProblem(problem: ApiProblem): string {
  if (problem.code === "QUOTA_EXCEEDED") {
    return t("reader.translate.errorQuotaExceeded")
  }
  if (problem.code === "AI_UNAVAILABLE") {
    return t("reader.translate.errorAiUnavailable")
  }
  if (problem.code === "FORBIDDEN") {
    const base = t("errors.FORBIDDEN")
    if (problem.detail && problem.detail !== base) {
      return `${base} ${problem.detail}`
    }
    return base
  }
  return getProblemMessage(problem)
}

export async function parseReaderProblem(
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
    // Non-JSON responses fall back to status mapping below.
  }

  if (response.status === 401) {
    return { code: "UNAUTHENTICATED", requestId: headerRequestId }
  }
  if (response.status === 403) {
    return { code: "FORBIDDEN", requestId: headerRequestId }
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
