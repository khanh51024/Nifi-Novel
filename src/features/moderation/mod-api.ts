"use client"

import "@/components/i18n/register-mod"

import { t } from "@/components/i18n/t"
import { novelPageSchema, type NovelCard } from "@/lib/contracts/catalog"
import {
  modReportPageSchema,
  modUserProfileSchema,
  queuePageSchema,
  type ModReportPage,
  type ModUserProfile,
  type QueuePage,
  type QueueSource,
  type QueueStatus,
  type ReportStatus,
} from "@/lib/contracts/moderation"
import {
  studioChapterDetailSchema,
  type StudioChapterDetail,
} from "@/lib/contracts/studio"
import {
  modTakedownPageSchema,
  type ModTakedownPage,
} from "@/lib/contracts/takedown"
import type { TargetType } from "@/lib/contracts/community"
import {
  banInputSchema,
  commentVisibilityInputSchema,
  muteInputSchema,
  queueDecisionInputSchema,
  reportDecisionInputSchema,
  warnInputSchema,
  type BanInput,
  type CommentVisibilityInput,
  type MuteInput,
  type QueueDecisionInput,
  type ReportDecisionInput,
  type WarnInput,
} from "@/lib/schemas/moderation"
import {
  takedownDecisionInputSchema,
  type TakedownDecisionInput,
} from "@/lib/schemas/takedown"

export interface ModProblem {
  status: number
  code: string
  type?: string
  detail?: string
  retryAfter?: number
  requestId?: string
}

export class ModApiError extends Error {
  readonly problem: ModProblem

  constructor(problem: ModProblem, message: string) {
    super(message)
    this.name = "ModApiError"
    this.problem = problem
  }

  get isUnauthenticated(): boolean {
    return (
      this.problem.status === 401 || this.problem.code === "UNAUTHENTICATED"
    )
  }

  get isMfaRequired(): boolean {
    return (
      this.problem.status === 403 &&
      (this.problem.code === "MFA_REQUIRED" ||
        this.problem.type === "/errors/mfa-required")
    )
  }

  get isForbidden(): boolean {
    return this.problem.status === 403 && !this.isMfaRequired
  }

  get isNotFound(): boolean {
    return this.problem.status === 404
  }

  get isConflict(): boolean {
    return this.problem.status === 409
  }

  get isRateLimited(): boolean {
    return (
      this.problem.status === 429 ||
      this.problem.code === "RATE_LIMITED" ||
      this.problem.code === "QUOTA_EXCEEDED"
    )
  }
}

export async function parseModProblem(
  response: Response,
  fallbackMessage: string
): Promise<ModProblem> {
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined
  const retryAfterRaw = response.headers.get("Retry-After")
  const retryAfterHeader =
    retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.max(1, Math.ceil(Number(retryAfterRaw)))
      : undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const code =
        typeof record.code === "string" && record.code.length > 0
          ? record.code
          : defaultCodeForStatus(response.status)
      return {
        status: response.status,
        code,
        type: typeof record.type === "string" ? record.type : undefined,
        detail:
          typeof record.detail === "string" && record.detail.trim().length > 0
            ? record.detail
            : typeof record.title === "string" && record.title.trim().length > 0
              ? record.title
              : undefined,
        retryAfter:
          typeof record.retryAfter === "number" &&
          Number.isFinite(record.retryAfter)
            ? Math.max(1, Math.ceil(record.retryAfter))
            : retryAfterHeader,
        requestId:
          typeof record.requestId === "string"
            ? record.requestId
            : headerRequestId,
      }
    }
  } catch {
    // Fall back to HTTP status mapping for non-JSON responses.
  }

  return {
    status: response.status,
    code: defaultCodeForStatus(response.status),
    detail: response.status >= 500 ? undefined : fallbackMessage,
    retryAfter: retryAfterHeader,
    requestId: headerRequestId,
  }
}

function defaultCodeForStatus(status: number): string {
  if (status === 401) return "UNAUTHENTICATED"
  if (status === 403 || status === 404) return "FORBIDDEN"
  if (status === 409) return "VALIDATION_FAILED"
  if (status === 429) return "RATE_LIMITED"
  if (status >= 500) return "INTERNAL"
  return "UNKNOWN"
}

export function formatModProblem(
  problem: ModProblem,
  fallbackMessage: string
): string {
  if (problem.status === 0 || problem.code === "NETWORK") {
    return t("mod.errors.network")
  }
  if (problem.status === 401 || problem.code === "UNAUTHENTICATED") {
    return t("mod.errors.unauthenticated")
  }
  if (
    problem.status === 403 &&
    (problem.code === "MFA_REQUIRED" ||
      problem.type === "/errors/mfa-required")
  ) {
    return problem.detail ?? t("mod.errors.mfaRequired")
  }
  if (problem.status === 403) {
    return problem.detail ?? t("mod.errors.forbidden")
  }
  if (problem.status === 404) {
    return t("mod.errors.notFound")
  }
  if (problem.status === 409) {
    return problem.detail ?? t("mod.errors.conflict")
  }
  if (problem.status === 429 || problem.code === "RATE_LIMITED") {
    if (problem.retryAfter !== undefined) {
      return t("mod.errors.rateLimitedWithRetry", {
        seconds: problem.retryAfter,
      })
    }
    return t("mod.errors.rateLimited")
  }
  if (problem.code === "MAINTENANCE") {
    return t("errors.MAINTENANCE")
  }
  return problem.detail ?? fallbackMessage
}

/**
 * Never auto-retry 4xx errors (including 429 RATE_LIMITED, 403, 404, 409).
 */
export function shouldRetryModQuery(
  failureCount: number,
  error: unknown
): boolean {
  if (failureCount >= 1) return false
  if (error instanceof ModApiError) {
    const { status, code } = error.problem
    return status === 0 || (status === 503 && code !== "MAINTENANCE")
  }
  return false
}

async function requestModApi<T>(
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
    throw new ModApiError(
      { status: 0, code: "NETWORK" },
      t("mod.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseModProblem(response, fallbackError)
    const message = formatModProblem(problem, fallbackError)
    throw new ModApiError(problem, message)
  }

  if (response.status === 204) {
    return parse(undefined)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export async function fetchModQueue(params: {
  status: QueueStatus
  type?: TargetType
  source?: QueueSource
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<QueuePage> {
  const search = new URLSearchParams({
    status: params.status,
    limit: String(params.limit ?? 20),
  })
  if (params.type) search.set("type", params.type)
  if (params.source) search.set("source", params.source)
  if (params.cursor) search.set("cursor", params.cursor)

  return requestModApi(
    `/api/v1/mod/queue?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("mod.errors.loadQueue"),
    },
    (raw) => queuePageSchema.parse(raw)
  )
}

export async function decideModQueueItem(
  queueId: string,
  input: QueueDecisionInput
): Promise<void> {
  const payload = queueDecisionInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/queue/${encodeURIComponent(queueId)}/decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.decideQueue"),
    },
    () => undefined
  )
}

export async function fetchModReports(params: {
  status?: ReportStatus
  targetType?: TargetType
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<ModReportPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
  })
  if (params.status) search.set("status", params.status)
  if (params.targetType) search.set("targetType", params.targetType)
  if (params.cursor) search.set("cursor", params.cursor)

  return requestModApi(
    `/api/v1/mod/reports?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("mod.errors.loadReports"),
    },
    (raw) => modReportPageSchema.parse(raw)
  )
}

export async function decideModReportItem(
  reportId: string,
  input: ReportDecisionInput
): Promise<void> {
  const payload = reportDecisionInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/reports/${encodeURIComponent(reportId)}/decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.decideReport"),
    },
    () => undefined
  )
}

export async function setModCommentVisibility(
  commentId: string,
  input: CommentVisibilityInput
): Promise<void> {
  const payload = commentVisibilityInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/comments/${encodeURIComponent(commentId)}/visibility`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.commentVisibility"),
    },
    () => undefined
  )
}

export async function fetchModUserProfile(
  userId: string,
  signal?: AbortSignal
): Promise<ModUserProfile> {
  return requestModApi(
    `/api/v1/mod/users/${encodeURIComponent(userId)}`,
    {
      method: "GET",
      signal,
      fallbackError: t("mod.errors.loadUser"),
    },
    (raw) => modUserProfileSchema.parse(raw)
  )
}

export async function warnModUser(
  userId: string,
  input: WarnInput
): Promise<void> {
  const payload = warnInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/users/${encodeURIComponent(userId)}/warn`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.userAction"),
    },
    () => undefined
  )
}

export async function muteModUser(
  userId: string,
  input: MuteInput
): Promise<void> {
  const payload = muteInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/users/${encodeURIComponent(userId)}/mute`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.userAction"),
    },
    () => undefined
  )
}

export async function banModUser(
  userId: string,
  input: BanInput
): Promise<void> {
  const payload = banInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/users/${encodeURIComponent(userId)}/ban`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.userAction"),
    },
    () => undefined
  )
}

export async function unbanModUser(userId: string): Promise<void> {
  await requestModApi(
    `/api/v1/mod/users/${encodeURIComponent(userId)}/unban`,
    {
      method: "POST",
      fallbackError: t("mod.errors.userAction"),
    },
    () => undefined
  )
}

export async function fetchModTakedowns(params: {
  status?: ReportStatus
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<ModTakedownPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
  })
  if (params.status) search.set("status", params.status)
  if (params.cursor) search.set("cursor", params.cursor)

  return requestModApi(
    `/api/v1/mod/takedown-requests?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("mod.errors.loadTakedowns"),
    },
    (raw) => modTakedownPageSchema.parse(raw)
  )
}

export async function decideModTakedown(
  takedownId: string,
  input: TakedownDecisionInput
): Promise<void> {
  const payload = takedownDecisionInputSchema.parse(input)
  await requestModApi(
    `/api/v1/mod/takedown-requests/${encodeURIComponent(takedownId)}/decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("mod.errors.decideTakedown"),
    },
    () => undefined
  )
}

export async function searchModNovels(params: {
  q: string
  limit?: number
  signal?: AbortSignal
}): Promise<NovelCard[]> {
  const trimmed = params.q.trim()
  if (trimmed.length === 0) return []

  const search = new URLSearchParams({
    q: trimmed,
    limit: String(params.limit ?? 8),
  })

  const page = await requestModApi(
    `/api/v1/novels?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("mod.errors.searchNovels"),
    },
    (raw) => novelPageSchema.parse(raw)
  )
  return page.items
}

export async function fetchModChapterPreview(
  chapterId: string,
  signal?: AbortSignal
): Promise<StudioChapterDetail> {
  return requestModApi(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}`,
    {
      method: "GET",
      signal,
      fallbackError: t("mod.errors.loadChapterPreview"),
    },
    (raw) => studioChapterDetailSchema.parse(raw)
  )
}
