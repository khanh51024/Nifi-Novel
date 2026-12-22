"use client"

import "@/components/i18n/register-admin"

import { z } from "zod"

import { t } from "@/components/i18n/t"
import {
  adminAuthorRequestPageSchema,
  adminUserPageSchema,
  adminUserSchema,
  type AdminAuthorRequestPage,
  type AdminUser,
  type AdminUserPage,
} from "@/lib/contracts/admin"
import { novelCardSchema, type NovelCard } from "@/lib/contracts/catalog"
import {
  announcementSchema,
  type Announcement,
} from "@/lib/contracts/notifications"
import type { AuthorRequestStatus } from "@/lib/contracts/takedown"
import {
  announcementInputSchema,
  authorRequestDecisionInputSchema,
  featuredInputSchema,
  roleChangeInputSchema,
  trustLevelInputSchema,
  type AnnouncementInput,
  type AppRole,
  type AuthorRequestDecisionInput,
  type FeaturedInput,
  type RoleChangeInput,
  type TrustLevelInput,
} from "@/lib/schemas/admin"

export interface AdminProblem {
  status: number
  code: string
  type?: string
  detail?: string
  retryAfter?: number
  requestId?: string
}

export class AdminApiError extends Error {
  readonly problem: AdminProblem

  constructor(problem: AdminProblem, message: string) {
    super(message)
    this.name = "AdminApiError"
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

function defaultCodeForStatus(status: number): string {
  if (status === 401) return "UNAUTHENTICATED"
  if (status === 403 || status === 404) return "FORBIDDEN"
  if (status === 400 || status === 409) return "VALIDATION_FAILED"
  if (status === 429) return "RATE_LIMITED"
  if (status >= 500) return "INTERNAL"
  return "UNKNOWN"
}

export async function parseAdminProblem(
  response: Response,
  fallbackMessage: string
): Promise<AdminProblem> {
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
    // Non-JSON error body: fall back to HTTP status mapping.
  }

  return {
    status: response.status,
    code: defaultCodeForStatus(response.status),
    detail: response.status >= 500 ? undefined : fallbackMessage,
    retryAfter: retryAfterHeader,
    requestId: headerRequestId,
  }
}

export function formatAdminProblem(
  problem: AdminProblem,
  fallbackMessage: string
): string {
  if (problem.status === 0 || problem.code === "NETWORK") {
    return t("admin.errors.network")
  }
  if (problem.status === 401 || problem.code === "UNAUTHENTICATED") {
    return t("admin.errors.unauthenticated")
  }
  if (
    problem.status === 403 &&
    (problem.code === "MFA_REQUIRED" ||
      problem.type === "/errors/mfa-required")
  ) {
    return problem.detail ?? t("admin.errors.mfaRequired")
  }
  if (problem.status === 403) {
    return problem.detail ?? t("admin.errors.forbidden")
  }
  if (problem.status === 404) {
    return t("admin.errors.notFound")
  }
  if (problem.status === 409) {
    return problem.detail ?? t("admin.errors.conflict")
  }
  if (problem.status === 429 || problem.code === "RATE_LIMITED") {
    if (problem.retryAfter !== undefined) {
      return t("admin.errors.rateLimitedWithRetry", {
        seconds: problem.retryAfter,
      })
    }
    return t("admin.errors.rateLimited")
  }
  return problem.detail ?? fallbackMessage
}

/**
 * Never auto-retry 4xx responses (including 401, 403, 404, 409, 429).
 */
export function shouldRetryAdminQuery(
  failureCount: number,
  error: unknown
): boolean {
  if (failureCount >= 1) return false
  if (error instanceof AdminApiError) {
    const { status } = error.problem
    return status === 0 || status === 503
  }
  return false
}

async function requestAdminApi<T>(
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
    throw new AdminApiError(
      { status: 0, code: "NETWORK" },
      t("admin.errors.network")
    )
  }

  if (!response.ok) {
    const problem = await parseAdminProblem(response, fallbackError)
    const message = formatAdminProblem(problem, fallbackError)
    throw new AdminApiError(problem, message)
  }

  if (response.status === 204) {
    return parse(undefined)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export async function fetchAdminUsers(params: {
  q?: string
  role?: AppRole
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<AdminUserPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
  })
  const trimmed = params.q?.trim() ?? ""
  if (trimmed.length >= 2) search.set("q", trimmed)
  if (params.role) search.set("role", params.role)
  if (params.cursor) search.set("cursor", params.cursor)

  return requestAdminApi(
    `/api/v1/admin/users?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("admin.errors.loadUsers"),
    },
    (raw) => adminUserPageSchema.parse(raw)
  )
}

export async function setAdminUserRole(
  userId: string,
  input: RoleChangeInput
): Promise<AdminUser> {
  const payload = roleChangeInputSchema.parse(input)
  return requestAdminApi(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/roles`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.updateRole"),
    },
    (raw) => adminUserSchema.parse(raw)
  )
}

export async function setAdminUserTrust(
  userId: string,
  input: TrustLevelInput
): Promise<AdminUser> {
  const payload = trustLevelInputSchema.parse(input)
  return requestAdminApi(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/trust`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.updateTrust"),
    },
    (raw) => adminUserSchema.parse(raw)
  )
}

export async function fetchAdminAuthorRequests(params: {
  status: AuthorRequestStatus
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<AdminAuthorRequestPage> {
  const search = new URLSearchParams({
    status: params.status,
    limit: String(params.limit ?? 20),
  })
  if (params.cursor) search.set("cursor", params.cursor)

  return requestAdminApi(
    `/api/v1/admin/author-requests?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("admin.errors.loadAuthorRequests"),
    },
    (raw) => adminAuthorRequestPageSchema.parse(raw)
  )
}

export async function decideAdminAuthorRequest(
  requestId: string,
  input: AuthorRequestDecisionInput
): Promise<void> {
  const payload = authorRequestDecisionInputSchema.parse(input)
  await requestAdminApi(
    `/api/v1/admin/author-requests/${encodeURIComponent(requestId)}/decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.decideAuthorRequest"),
    },
    () => undefined
  )
}

const announcementListSchema = z.array(announcementSchema)
const announcementPatchPayloadSchema = z
  .strictObject(announcementInputSchema.shape)
  .partial()
  .refine((patch) => Object.keys(patch).length > 0)

export type AnnouncementPatchInput = z.infer<
  typeof announcementPatchPayloadSchema
>

export async function fetchAdminAnnouncements(
  signal?: AbortSignal
): Promise<Announcement[]> {
  return requestAdminApi(
    "/api/v1/admin/announcements",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadAnnouncements"),
    },
    (raw) => announcementListSchema.parse(raw)
  )
}

export async function createAdminAnnouncement(
  input: AnnouncementInput
): Promise<Announcement> {
  const payload = announcementInputSchema.parse(input)
  return requestAdminApi(
    "/api/v1/admin/announcements",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveAnnouncement"),
    },
    (raw) => announcementSchema.parse(raw)
  )
}

export async function updateAdminAnnouncement(
  announcementId: string,
  patch: AnnouncementPatchInput
): Promise<Announcement> {
  const payload = announcementPatchPayloadSchema.parse(patch)
  return requestAdminApi(
    `/api/v1/admin/announcements/${encodeURIComponent(announcementId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.saveAnnouncement"),
    },
    (raw) => announcementSchema.parse(raw)
  )
}

const novelCardListSchema = z.array(novelCardSchema)

export async function fetchFeaturedNovels(
  signal?: AbortSignal
): Promise<NovelCard[]> {
  return requestAdminApi(
    "/api/v1/rankings?type=featured&limit=50",
    {
      method: "GET",
      signal,
      fallbackError: t("admin.errors.loadFeatured"),
    },
    (raw) => novelCardListSchema.parse(raw)
  )
}

export async function setAdminNovelFeatured(
  novelId: string,
  input: FeaturedInput
): Promise<void> {
  const payload = featuredInputSchema.parse(input)
  await requestAdminApi(
    `/api/v1/admin/novels/${encodeURIComponent(novelId)}/featured`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("admin.errors.updateFeatured"),
    },
    () => undefined
  )
}
