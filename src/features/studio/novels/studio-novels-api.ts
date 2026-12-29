"use client"

import { z } from "zod"

import { getProblemMessage, type ApiProblem } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { genreSchema, type Genre } from "@/lib/contracts/catalog"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"
import {
  coverUploadResultSchema,
  novelCreatedSchema,
  novelUpdateResultSchema,
  studioNovelDetailSchema,
  studioNovelPageSchema,
  studioStatsSchema,
  withdrawResultSchema,
  type CoverUploadResult,
  type NovelCreated,
  type NovelUpdateResult,
  type StudioNovelDetail,
  type StudioNovelPage,
  type StudioStats,
  type WithdrawResult,
} from "@/lib/contracts/studio"
import {
  appealInputSchema,
  type AppealInput,
} from "@/lib/schemas/moderation"
import {
  novelDraftInputSchema,
  novelUpdateInputSchema,
  withdrawInputSchema,
  type NovelDraftInput,
  type NovelState,
  type NovelUpdateInput,
} from "@/lib/schemas/studio"

const KNOWN_CODES = new Set<string>(errorCodes)
const HO_CHI_MINH_TZ = "Asia/Ho_Chi_Minh"

const submitResultSchema = z.object({
  queueId: z.string().min(1),
})

const genresListSchema = z.array(genreSchema)

export type SubmitNovelResult = z.infer<typeof submitResultSchema>

export class StudioNovelsApiError extends Error {
  readonly status: number
  readonly problem: ApiProblem
  readonly fieldErrors: Record<string, string>

  constructor(
    status: number,
    problem: ApiProblem,
    formattedMessage: string,
    fieldErrors: Record<string, string> = {}
  ) {
    super(formattedMessage)
    this.name = "StudioNovelsApiError"
    this.status = status
    this.problem = problem
    this.fieldErrors = fieldErrors
  }
}

function extractFieldErrors(record: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {}

  if (record.fields && typeof record.fields === "object" && !Array.isArray(record.fields)) {
    for (const [key, val] of Object.entries(record.fields as Record<string, unknown>)) {
      if (typeof val === "string" && val.trim()) {
        result[key] = val.trim()
      }
    }
  }

  if (Array.isArray(record.fields)) {
    for (const item of record.fields) {
      if (typeof item === "string" && item.trim()) {
        result[item.trim()] =
          typeof record.detail === "string" && record.detail.trim()
            ? record.detail.trim()
            : t("errors.VALIDATION_FAILED")
      }
    }
  }

  if (Array.isArray(record.errors)) {
    for (const item of record.errors) {
      if (item && typeof item === "object") {
        const entry = item as Record<string, unknown>
        const field =
          typeof entry.field === "string"
            ? entry.field
            : typeof entry.path === "string"
              ? entry.path
              : null
        const message =
          typeof entry.message === "string"
            ? entry.message
            : typeof entry.reason === "string"
              ? entry.reason
              : null
        if (field && message) {
          result[field] = message
        }
      }
    }
  }

  return result
}

export function formatStudioApiMessage(status: number, problem: ApiProblem): string {
  if (status === 409 && problem.detail) {
    return problem.detail
  }
  if (status === 413) {
    return problem.detail || t("studio.novels.cover.errorServer413")
  }
  if (problem.code === "VALIDATION_FAILED" && problem.detail) {
    return problem.detail
  }
  if (problem.code === "FORBIDDEN" && problem.detail) {
    return problem.detail
  }
  return getProblemMessage(problem)
}

function parseRawProblem(
  status: number,
  rawBody: unknown,
  headerRequestId: string | undefined,
  retryAfterHeader: string | null,
  fallbackMessage: string
): { problem: ApiProblem; fieldErrors: Record<string, string> } {
  const retryAfter =
    retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
      ? Math.ceil(Number(retryAfterHeader))
      : undefined

  if (rawBody && typeof rawBody === "object") {
    const record = rawBody as Record<string, unknown>
    const rawCode = typeof record.code === "string" ? record.code : ""
    const fieldErrors = extractFieldErrors(record)
    if (KNOWN_CODES.has(rawCode)) {
      return {
        problem: {
          code: rawCode as ErrorCode,
          detail: typeof record.detail === "string" ? record.detail : undefined,
          reason: typeof record.reason === "string" ? record.reason : undefined,
          retryAfter:
            typeof record.retryAfter === "number" ? record.retryAfter : retryAfter,
          requestId:
            typeof record.requestId === "string"
              ? record.requestId
              : headerRequestId,
        },
        fieldErrors,
      }
    }
    if (typeof record.detail === "string" && record.detail.trim()) {
      return {
        problem: {
          code:
            status === 401
              ? "UNAUTHENTICATED"
              : status === 403 || status === 404
                ? "FORBIDDEN"
                : status === 400 || status === 409 || status === 413
                  ? "VALIDATION_FAILED"
                  : status === 422
                    ? "CONTENT_BLOCKED"
                    : status === 429
                      ? "RATE_LIMITED"
                      : status >= 500
                        ? "INTERNAL"
                        : "UNKNOWN",
          detail: record.detail,
          retryAfter,
          requestId: headerRequestId,
        },
        fieldErrors,
      }
    }
  }

  if (status === 401) {
    return {
      problem: { code: "UNAUTHENTICATED", requestId: headerRequestId },
      fieldErrors: {},
    }
  }
  if (status === 403 || status === 404) {
    return {
      problem: { code: "FORBIDDEN", requestId: headerRequestId },
      fieldErrors: {},
    }
  }
  if (status === 400 || status === 409 || status === 413) {
    return {
      problem: {
        code: "VALIDATION_FAILED",
        detail: fallbackMessage,
        requestId: headerRequestId,
      },
      fieldErrors: {},
    }
  }
  if (status === 422) {
    return {
      problem: { code: "CONTENT_BLOCKED", requestId: headerRequestId },
      fieldErrors: {},
    }
  }
  if (status === 429) {
    return {
      problem: { code: "RATE_LIMITED", retryAfter, requestId: headerRequestId },
      fieldErrors: {},
    }
  }

  return {
    problem: {
      code: status >= 500 ? "INTERNAL" : "UNKNOWN",
      detail: fallbackMessage,
      requestId: headerRequestId,
    },
    fieldErrors: {},
  }
}

export async function studioNovelsRequest<T>(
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
    throw new StudioNovelsApiError(0, problem, getProblemMessage(problem))
  }

  if (!response.ok) {
    let rawBody: unknown = null
    try {
      rawBody = await response.json()
    } catch {
      rawBody = null
    }
    const { problem, fieldErrors } = parseRawProblem(
      response.status,
      rawBody,
      response.headers.get("X-Request-Id") ?? undefined,
      response.headers.get("Retry-After"),
      fallbackError ?? t("common.states.errorTitle")
    )
    throw new StudioNovelsApiError(
      response.status,
      problem,
      formatStudioApiMessage(response.status, problem),
      fieldErrors
    )
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const studioNovelsQueryKeys = {
  all: ["studio", "novels"] as const,
  list: (state: NovelState | "all") => ["studio", "novels", "list", state] as const,
  detail: (id: string) => ["studio", "novels", "detail", id] as const,
  stats: (id: string, from: string, to: string) =>
    ["studio", "novels", "stats", id, from, to] as const,
  genres: ["catalog", "genres"] as const,
}

export async function listStudioNovels(params: {
  state?: NovelState
  cursor?: string
  limit?: number
}): Promise<StudioNovelPage> {
  const search = new URLSearchParams()
  if (params.state) {
    search.set("state", params.state)
  }
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }
  if (params.limit) {
    search.set("limit", String(params.limit))
  }
  const qs = search.toString()
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/studio/novels${qs ? `?${qs}` : ""}`,
    {
      fallbackError: t("studio.novels.list.errorTitle"),
    }
  )
  return studioNovelPageSchema.parse(raw)
}

export async function getStudioNovelDetail(id: string): Promise<StudioNovelDetail> {
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/studio/novels/${encodeURIComponent(id)}`,
    {
      fallbackError: t("studio.novels.editor.notFoundTitle"),
    }
  )
  return studioNovelDetailSchema.parse(raw)
}

export async function getStudioNovelStats(
  id: string,
  from: string,
  to: string
): Promise<StudioStats> {
  const search = new URLSearchParams({ from, to })
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/studio/novels/${encodeURIComponent(id)}/stats?${search.toString()}`,
    {
      fallbackError: t("studio.novels.stats.errorTitle"),
    }
  )
  return studioStatsSchema.parse(raw)
}

export async function listCatalogGenres(): Promise<Genre[]> {
  const raw = await studioNovelsRequest<unknown>("/api/v1/genres", {
    fallbackError: t("studio.novels.editor.fields.genresError"),
  })
  return genresListSchema.parse(raw)
}

export async function createStudioNovel(
  input: NovelDraftInput
): Promise<NovelCreated> {
  const payload = novelDraftInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>("/api/v1/novels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return novelCreatedSchema.parse(raw)
}

export async function updateStudioNovel(
  id: string,
  input: NovelUpdateInput
): Promise<NovelUpdateResult> {
  const payload = novelUpdateInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/novels/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
  return novelUpdateResultSchema.parse(raw)
}

export async function submitStudioNovel(id: string): Promise<SubmitNovelResult> {
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/novels/${encodeURIComponent(id)}/submit`,
    {
      method: "POST",
    }
  )
  return submitResultSchema.parse(raw)
}

export async function setStudioNovelHidden(
  id: string,
  hidden: boolean
): Promise<void> {
  await studioNovelsRequest<void>(
    `/api/v1/novels/${encodeURIComponent(id)}/hidden`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden }),
    }
  )
}

export async function deleteStudioNovel(id: string): Promise<void> {
  await studioNovelsRequest<void>(
    `/api/v1/novels/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    }
  )
}

export async function withdrawStudioNovel(
  targetId: string
): Promise<WithdrawResult> {
  const payload = withdrawInputSchema.parse({
    targetType: "novel",
    targetId,
  })
  const raw = await studioNovelsRequest<unknown>("/api/v1/studio/withdraw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return withdrawResultSchema.parse(raw)
}

export async function appealNovelDecision(
  queueId: string,
  input: AppealInput
): Promise<void> {
  const payload = appealInputSchema.parse(input)
  await studioNovelsRequest<unknown>(
    `/api/v1/moderation/${encodeURIComponent(queueId)}/appeal`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
}

export function uploadStudioNovelCover(
  id: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<CoverUploadResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    formData.append("file", file)

    const xhr = new XMLHttpRequest()
    xhr.open("POST", `/api/v1/novels/${encodeURIComponent(id)}/cover`)
    xhr.withCredentials = true

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100))
        onProgress?.(pct)
      }
    })

    xhr.addEventListener("error", () => {
      const problem: ApiProblem = { code: "NETWORK" }
      reject(new StudioNovelsApiError(0, problem, getProblemMessage(problem)))
    })

    xhr.addEventListener("load", () => {
      let rawBody: unknown = null
      try {
        rawBody = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        rawBody = null
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          onProgress?.(100)
          resolve(coverUploadResultSchema.parse(rawBody))
        } catch {
          const problem: ApiProblem = { code: "INTERNAL" }
          reject(
            new StudioNovelsApiError(
              xhr.status,
              problem,
              getProblemMessage(problem)
            )
          )
        }
        return
      }

      const fallbackMessage =
        xhr.status === 413
          ? t("studio.novels.cover.errorServer413")
          : xhr.status === 400
            ? t("studio.novels.cover.errorServer400")
            : t("common.states.errorTitle")

      const { problem, fieldErrors } = parseRawProblem(
        xhr.status,
        rawBody,
        xhr.getResponseHeader("X-Request-Id") ?? undefined,
        xhr.getResponseHeader("Retry-After"),
        fallbackMessage
      )
      reject(
        new StudioNovelsApiError(
          xhr.status,
          problem,
          formatStudioApiMessage(xhr.status, problem),
          fieldErrors
        )
      )
    })

    xhr.send(formData)
  })
}

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: HO_CHI_MINH_TZ,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

const shortDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: HO_CHI_MINH_TZ,
  day: "2-digit",
  month: "2-digit",
})

const fullDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: HO_CHI_MINH_TZ,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
})

const isoDatePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HO_CHI_MINH_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

export function formatStudioDateTime(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return dateTimeFormatter.format(parsed)
}

export function formatStudioShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00+07:00`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return shortDateFormatter.format(parsed)
}

export function formatStudioFullDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00+07:00`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return fullDateFormatter.format(parsed)
}

export function getLast30DaysRangeHoChiMinh(now: Date = new Date()): {
  from: string
  to: string
} {
  const to = isoDatePartsFormatter.format(now)
  const anchor = new Date(`${to}T12:00:00+07:00`)
  anchor.setUTCDate(anchor.getUTCDate() - 29)
  const from = isoDatePartsFormatter.format(anchor)
  return { from, to }
}
