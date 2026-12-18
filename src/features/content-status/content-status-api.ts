"use client"

import { formatNumber, t } from "@/components/i18n/t"
import {
  formatStudioApiMessage,
  StudioNovelsApiError,
  studioNovelsRequest,
} from "@/features/studio/novels/studio-novels-api"
import {
  contentStatusSchema,
  type ContentStatus,
} from "@/lib/contracts/content-status"
import {
  appealCreatedSchema,
  type AppealCreated,
} from "@/lib/contracts/moderation"
import {
  contentStatusParamsSchema,
  type ContentType,
} from "@/lib/schemas/content-status"
import {
  appealInputSchema,
  type AppealInput,
} from "@/lib/schemas/moderation"

export { formatStudioApiMessage, StudioNovelsApiError, studioNovelsRequest }

export const contentStatusQueryKeys = {
  all: ["content-status"] as const,
  detail: (type: ContentType, id: string) =>
    ["content-status", type, id] as const,
}

export async function fetchContentStatus(
  type: ContentType,
  id: string,
  signal?: AbortSignal
): Promise<ContentStatus> {
  const params = contentStatusParamsSchema.parse({ type, id })
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/content-status/${encodeURIComponent(params.type)}/${encodeURIComponent(params.id)}`,
    {
      method: "GET",
      signal,
      fallbackError: t("contentStatus.errors.loadFailed"),
    }
  )
  return contentStatusSchema.parse(raw)
}

export async function submitModerationAppeal(
  queueId: string,
  input: AppealInput
): Promise<AppealCreated> {
  const payload = appealInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/moderation/${encodeURIComponent(queueId)}/appeal`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      fallbackError: t("comments.errors.appeal"),
    }
  )
  const parsed = appealCreatedSchema.safeParse(raw)
  if (parsed.success) {
    return parsed.data
  }
  const fallbackId =
    raw && typeof raw === "object" && "id" in raw
      ? (raw as { id?: unknown }).id
      : undefined
  if (typeof fallbackId === "string" && fallbackId.length > 0) {
    return appealCreatedSchema.parse({ queueId: fallbackId })
  }
  return appealCreatedSchema.parse(raw)
}

export function formatContentStatusRateLimitMessage(
  retryAfter?: number
): string {
  if (typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) {
    return t("contentStatus.errors.rateLimitedWithRetry", {
      seconds: formatNumber(Math.ceil(retryAfter)),
    })
  }
  return t("contentStatus.errors.rateLimited")
}
