"use client"

import type { z } from "zod"

import { getProblemMessage } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"
import { accountPaths } from "@/lib/contracts/account"

export type AuthErrorCode = ErrorCode | "NETWORK" | "UNKNOWN"

export interface AuthProblem {
  status: number
  code: AuthErrorCode
  type?: string
  retryAfter?: number
  requestId?: string
}

export type AuthRequestResult<T> =
  | { ok: true; data: T }
  | { ok: false; problem: AuthProblem }

export type AuthErrorContext = "signIn" | "resetPassword" | "mfa" | "default"

const ERROR_CODE_SET = new Set<string>(errorCodes)

function isKnownErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && ERROR_CODE_SET.has(value)
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined
  const seconds = Number(headerValue.trim())
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined
  return Math.ceil(seconds)
}

/**
 * Only allow relative in-app destinations so login/MFA redirects cannot leave the site.
 */
export function getSafeNextPath(
  rawNext: string | null | undefined,
  fallback = "/"
): string {
  if (!rawNext) return fallback
  if (
    !rawNext.startsWith("/") ||
    rawNext.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(rawNext)
  ) {
    return fallback
  }

  try {
    const origin = "http://localhost"
    const parsed = new URL(rawNext, origin)
    const decodedPath = decodeURIComponent(parsed.pathname)
    if (
      parsed.origin !== origin ||
      decodedPath.startsWith("//") ||
      /[\\\u0000-\u001f\u007f]/.test(decodedPath)
    ) {
      return fallback
    }
    return parsed.pathname + parsed.search + parsed.hash
  } catch {
    return fallback
  }
}

export function buildSignInHref(nextPath?: string | null): string {
  const safeNext = getSafeNextPath(nextPath, "/")
  if (safeNext === "/") return accountPaths.signIn
  return `${accountPaths.signIn}?next=${encodeURIComponent(safeNext)}`
}

export function buildGoogleOAuthHref(nextPath?: string | null): string {
  const safeNext = getSafeNextPath(nextPath, "/")
  if (safeNext === "/") return accountPaths.googleOAuth
  return `${accountPaths.googleOAuth}?next=${encodeURIComponent(safeNext)}`
}

export function redirectToSignIn(currentPath?: string): void {
  const rawCurrent =
    currentPath ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/")
  const target = buildSignInHref(getSafeNextPath(rawCurrent, "/"))
  window.location.assign(target)
}

export async function authRequest<T>(
  url: string,
  options?: { method?: "GET" | "POST"; body?: unknown }
): Promise<AuthRequestResult<T>> {
  const method = options?.method ?? (options?.body !== undefined ? "POST" : "GET")

  let response: Response
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers:
        options?.body !== undefined
          ? { "Content-Type": "application/json" }
          : undefined,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    return {
      ok: false,
      problem: {
        status: 0,
        code: "NETWORK",
      },
    }
  }

  if (response.ok) {
    try {
      const data = (await response.json()) as T
      return { ok: true, data }
    } catch {
      return {
        ok: false,
        problem: {
          status: response.status,
          code: "INTERNAL",
          requestId: response.headers.get("X-Request-Id") ?? undefined,
        },
      }
    }
  }

  const retryAfter = parseRetryAfter(response.headers.get("Retry-After"))
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const code: AuthErrorCode = isKnownErrorCode(record.code)
        ? record.code
        : response.status === 401
          ? "UNAUTHENTICATED"
          : response.status === 403
            ? "FORBIDDEN"
            : response.status === 429
              ? "RATE_LIMITED"
              : response.status >= 500
                ? "INTERNAL"
                : "UNKNOWN"

      return {
        ok: false,
        problem: {
          status:
            typeof record.status === "number" ? record.status : response.status,
          code,
          type: typeof record.type === "string" ? record.type : undefined,
          retryAfter,
          requestId:
            typeof record.requestId === "string"
              ? record.requestId
              : headerRequestId,
        },
      }
    }
  } catch {
    // Non-JSON error response falls through to status-based fallback.
  }

  return {
    ok: false,
    problem: {
      status: response.status,
      code:
        response.status === 401
          ? "UNAUTHENTICATED"
          : response.status === 403
            ? "FORBIDDEN"
            : response.status === 429
              ? "RATE_LIMITED"
              : response.status >= 500
                ? "INTERNAL"
                : "UNKNOWN",
      retryAfter,
      requestId: headerRequestId,
    },
  }
}

export function resolveAuthErrorMessage(
  problem: AuthProblem,
  context: AuthErrorContext = "default"
): string {
  if (problem.type === "/errors/mfa-required") {
    return t("auth.errors.mfaRequired")
  }
  if (problem.type === "/errors/account-banned") {
    return t("auth.errors.accountBanned")
  }
  if (context === "signIn" && problem.code === "UNAUTHENTICATED") {
    return t("auth.errors.signInFailed")
  }
  if (
    context === "resetPassword" &&
    (problem.code === "UNAUTHENTICATED" || problem.code === "VALIDATION_FAILED")
  ) {
    return t("auth.errors.resetFailed")
  }

  return getProblemMessage({
    code: problem.code,
    retryAfter: problem.retryAfter,
    requestId: problem.requestId,
  })
}

/**
 * Translate Zod validation issues into Vietnamese messages from messages/vi.json
 * so raw English Zod errors never reach the UI.
 */
export function mapAccountZodErrors(
  issues: readonly z.core.$ZodIssue[],
  rawValues: Record<string, string | undefined>
): Record<string, string> {
  const mapped: Record<string, string> = {}

  for (const issue of issues) {
    const field = String(issue.path[0] ?? "")
    if (!field || mapped[field]) continue

    switch (field) {
      case "email": {
        const value = rawValues.email?.trim() ?? ""
        if (!value) {
          mapped.email = t("auth.validation.emailRequired")
        } else if (issue.code === "too_big") {
          mapped.email = t("auth.validation.emailMax")
        } else {
          mapped.email = t("auth.validation.emailInvalid")
        }
        break
      }
      case "password": {
        const value = rawValues.password ?? ""
        if (!value) {
          mapped.password = t("auth.validation.passwordRequired")
        } else if (issue.code === "too_big") {
          mapped.password = t("auth.validation.passwordMax")
        } else {
          mapped.password = t("auth.validation.passwordMin")
        }
        break
      }
      case "tokenHash": {
        mapped.tokenHash = t("auth.validation.tokenHashMissing")
        break
      }
      case "code": {
        const value = rawValues.code?.trim() ?? ""
        mapped.code = value
          ? t("auth.validation.totpCodeInvalid")
          : t("auth.validation.totpCodeRequired")
        break
      }
      case "factorId":
      case "challengeId": {
        mapped[field] = t("auth.validation.factorRequired")
        break
      }
      case "captchaToken": {
        mapped.captchaToken = t("auth.validation.captchaRequired")
        break
      }
      default: {
        mapped[field] = t("errors.VALIDATION_FAILED")
      }
    }
  }

  return mapped
}

export function validateConfirmPassword(
  password: string,
  confirmPassword: string
): string | undefined {
  if (!confirmPassword) {
    return t("auth.validation.confirmPasswordRequired")
  }
  if (confirmPassword !== password) {
    return t("auth.validation.confirmPasswordMismatch")
  }
  return undefined
}
