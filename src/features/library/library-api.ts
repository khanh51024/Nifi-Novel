"use client"

import type { ApiProblem } from "@/components/common/notify"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"

const KNOWN_CODES = new Set<string>(errorCodes)

export async function parseLibraryProblem(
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
    // Non-JSON responses fall back to HTTP status mapping below.
  }

  if (response.status === 401) {
    return { code: "UNAUTHENTICATED", requestId: headerRequestId }
  }
  if (response.status === 403 || response.status === 404) {
    return { code: "FORBIDDEN", requestId: headerRequestId }
  }
  if (response.status === 400 || response.status === 422) {
    return { code: "VALIDATION_FAILED", requestId: headerRequestId }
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
