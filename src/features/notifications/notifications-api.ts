"use client"

import { z } from "zod"

import type { ApiProblem } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import {
  announcementSchema,
  markReadResultSchema,
  notificationPageSchema,
  notificationPrefsInputSchema,
  notificationPrefsSchema,
  unreadCountSchema,
  type Announcement,
  type MarkReadResult,
  type NotificationPage,
  type NotificationPrefs,
  type NotificationType,
  type UnreadCount,
} from "@/lib/contracts/notifications"
import type { UserSettings } from "@/lib/contracts/library"
import { userSettingsResponseSchema } from "@/lib/schemas/library"
import {
  markReadInputSchema,
  type MarkReadInput,
} from "@/lib/schemas/notifications"

const announcementListSchema = z.array(announcementSchema)

export interface NotificationProblem extends ApiProblem {
  status: number
}

export class NotificationsApiError extends Error {
  readonly problem: NotificationProblem

  constructor(problem: NotificationProblem, message: string) {
    super(message)
    this.name = "NotificationsApiError"
    this.problem = problem
  }
}

export async function parseNotificationProblem(
  response: Response,
  fallbackMessage: string
): Promise<{ problem: NotificationProblem; message: string }> {
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined
  const retryAfterRaw = response.headers.get("Retry-After")
  const headerRetryAfter =
    retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.ceil(Number(retryAfterRaw))
      : undefined

  let requestId = headerRequestId
  let retryAfter = headerRetryAfter
  let detail: string | undefined
  let code: string | undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      if (typeof record.code === "string" && record.code.length > 0) {
        code = record.code
      }
      if (typeof record.requestId === "string") {
        requestId = record.requestId
      }
      if (typeof record.retryAfter === "number") {
        retryAfter = Math.ceil(record.retryAfter)
      }
      if (typeof record.detail === "string") {
        detail = record.detail
      }
    }
  } catch {
    // Non-JSON response falls back to HTTP status mapping.
  }

  if (code === "MAINTENANCE") {
    return {
      problem: {
        status: response.status,
        code: "MAINTENANCE",
        detail,
        requestId,
      },
      message: t("errors.MAINTENANCE"),
    }
  }

  // Map strictly by HTTP status (404 uses FORBIDDEN code and 409 uses VALIDATION_FAILED code in errors.ts).
  switch (response.status) {
    case 401: {
      const message = t("notifications.errors.unauthenticated")
      return {
        problem: { status: 401, code: "UNAUTHENTICATED", detail, requestId },
        message,
      }
    }
    case 403: {
      const message = t("notifications.errors.forbidden")
      return {
        problem: { status: 403, code: "FORBIDDEN", detail, requestId },
        message,
      }
    }
    case 404: {
      const message = t("notifications.errors.notFound")
      return {
        problem: { status: 404, code: "FORBIDDEN", detail, requestId },
        message,
      }
    }
    case 409: {
      const message = t("notifications.errors.conflict")
      return {
        problem: { status: 409, code: "VALIDATION_FAILED", detail, requestId },
        message,
      }
    }
    case 429: {
      const seconds = retryAfter ?? 60
      const message = t("notifications.errors.rateLimited", { seconds })
      return {
        problem: {
          status: 429,
          code: "RATE_LIMITED",
          detail,
          retryAfter: seconds,
          requestId,
        },
        message,
      }
    }
    default: {
      const isServerError = response.status >= 500
      const message = isServerError
        ? t("notifications.errors.server")
        : fallbackMessage
      return {
        problem: {
          status: response.status,
          code: isServerError ? "INTERNAL" : "VALIDATION_FAILED",
          detail,
          requestId,
        },
        message,
      }
    }
  }
}

async function requestNotificationJson<T>(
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
    throw new NotificationsApiError(
      { status: 0, code: "NETWORK" },
      t("errors.NETWORK")
    )
  }

  if (!response.ok) {
    const { problem, message } = await parseNotificationProblem(
      response,
      fallbackError
    )
    throw new NotificationsApiError(problem, message)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export function shouldRetryNotificationQuery(
  failureCount: number,
  error: unknown
): boolean {
  if (failureCount >= 1) return false
  if (error instanceof NotificationsApiError) {
    return (
      error.problem.status === 0 ||
      (error.problem.status === 503 && error.problem.code !== "MAINTENANCE")
    )
  }
  return false
}

export async function fetchNotificationsPage(params: {
  type?: NotificationType
  unreadOnly?: boolean
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<NotificationPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
  })
  if (params.type) {
    search.set("type", params.type)
  }
  if (params.unreadOnly) {
    search.set("unreadOnly", "true")
  }
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }

  return requestNotificationJson(
    `/api/v1/me/notifications?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("notifications.errors.loadList"),
    },
    (raw) => notificationPageSchema.parse(raw)
  )
}

export async function fetchUnreadCount(
  signal?: AbortSignal
): Promise<UnreadCount> {
  return requestNotificationJson(
    "/api/v1/me/notifications/unread-count",
    {
      method: "GET",
      signal,
      fallbackError: t("notifications.errors.loadUnread"),
    },
    (raw) => unreadCountSchema.parse(raw)
  )
}

export async function markNotificationsRead(
  input: MarkReadInput
): Promise<MarkReadResult> {
  const payload = markReadInputSchema.parse(input)

  return requestNotificationJson(
    "/api/v1/me/notifications/read",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      fallbackError: t("notifications.errors.markRead"),
    },
    (raw) => markReadResultSchema.parse(raw)
  )
}

export async function fetchAnnouncements(
  signal?: AbortSignal
): Promise<Announcement[]> {
  return requestNotificationJson(
    "/api/v1/announcements",
    {
      method: "GET",
      signal,
      fallbackError: t("notifications.errors.loadAnnouncements"),
    },
    (raw) => announcementListSchema.parse(raw)
  )
}

export async function saveNotificationPrefs(params: {
  reader: UserSettings["reader"]
  voice: UserSettings["voice"]
  notify: NotificationPrefs
}): Promise<NotificationPrefs> {
  const validNotify = notificationPrefsInputSchema.parse(params.notify)

  // Preserve reader and voice fields; omit showMature when unchanged so accounts
  // with showMature=true do not require X-Age-Confirmed on notification updates.
  return requestNotificationJson(
    "/api/v1/me/settings",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reader: params.reader,
        voice: params.voice,
        notify: validNotify,
      }),
      fallbackError: t("settings.notify.errorFallback"),
    },
    (raw) => {
      const parsed = userSettingsResponseSchema.parse(raw)
      return notificationPrefsSchema.parse(parsed.notify)
    }
  )
}
