"use client"

import { t } from "@/components/i18n/t"
import {
  chapterCreateResultSchema,
  chapterImportResultSchema,
  chapterSubmitResultSchema,
  chapterUpdateResultSchema,
  studioChapterDetailSchema,
  studioChapterPageSchema,
  withdrawResultSchema,
  type ChapterCreateResult,
  type ChapterImportResult,
  type ChapterSubmitResult,
  type ChapterUpdateResult,
  type StudioChapter,
  type StudioChapterDetail,
  type StudioChapterPage,
  type WithdrawResult,
} from "@/lib/contracts/studio"
import {
  CHAPTER_BATCH_MAX,
  chapterCreateInputSchema,
  chapterOrderInputSchema,
  chapterSubmitInputSchema,
  chapterUpdateInputSchema,
  withdrawInputSchema,
  type ChapterCreateInput,
  type ChapterState,
  type ChapterUpdateInput,
} from "@/lib/schemas/studio"

import {
  formatStudioApiMessage,
  formatStudioDateTime,
  getStudioNovelDetail,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  studioNovelsRequest,
} from "../novels/studio-novels-api"

export {
  formatStudioApiMessage,
  formatStudioDateTime,
  getStudioNovelDetail,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  studioNovelsRequest,
}

export const studioChaptersQueryKeys = {
  all: ["studio", "chapters"] as const,
  byNovel: (novelId: string) => ["studio", "chapters", "novel", novelId] as const,
  list: (novelId: string, status: ChapterState | "all") =>
    ["studio", "chapters", "novel", novelId, "list", status] as const,
  detail: (chapterId: string) =>
    ["studio", "chapters", "detail", chapterId] as const,
}

export async function listStudioChapters(
  novelId: string,
  params: {
    status?: ChapterState
    cursor?: string
    limit?: number
  } = {}
): Promise<StudioChapterPage> {
  const search = new URLSearchParams()
  if (params.status) {
    search.set("status", params.status)
  }
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }
  if (params.limit) {
    search.set("limit", String(Math.min(params.limit, CHAPTER_BATCH_MAX)))
  }
  const qs = search.toString()
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/studio/novels/${encodeURIComponent(novelId)}/chapters${qs ? `?${qs}` : ""}`,
    {
      fallbackError: t("studio.chapters.list.errorTitle"),
    }
  )
  return studioChapterPageSchema.parse(raw)
}

/**
 * Tải đầy đủ toàn bộ chương của truyện (không lọc trạng thái, `limit=200` theo `nextCursor`)
 * để gửi đủ mọi ID khi gọi `PUT /api/v1/novels/{novelId}/chapters/order`.
 */
export async function listAllStudioChapters(
  novelId: string
): Promise<StudioChapter[]> {
  const collected: StudioChapter[] = []
  const seenIds = new Set<string>()
  const seenCursors = new Set<string>()
  let cursor: string | undefined = undefined

  for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
    const page = await listStudioChapters(novelId, {
      limit: CHAPTER_BATCH_MAX,
      cursor,
    })
    for (const item of page.items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id)
        collected.push(item)
      }
    }
    if (!page.nextCursor || seenCursors.has(page.nextCursor)) {
      break
    }
    seenCursors.add(page.nextCursor)
    cursor = page.nextCursor
  }

  return collected
}

export async function createStudioChapters(
  novelId: string,
  input: ChapterCreateInput
): Promise<ChapterCreateResult> {
  const payload = chapterCreateInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/novels/${encodeURIComponent(novelId)}/chapters`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
  return chapterCreateResultSchema.parse(raw)
}

export async function importStudioChaptersFile(
  novelId: string,
  file: File,
  signal?: AbortSignal
): Promise<ChapterImportResult> {
  const formData = new FormData()
  formData.append("file", file)
  try {
    const raw = await studioNovelsRequest<unknown>(
      `/api/v1/novels/${encodeURIComponent(novelId)}/chapters/import`,
      {
        method: "POST",
        body: formData,
        signal,
      }
    )
    return chapterImportResultSchema.parse(raw)
  } catch (error) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError")
    }
    throw error
  }
}

export async function submitStudioChapters(
  novelId: string,
  chapterIds: string[]
): Promise<ChapterSubmitResult> {
  const payload = chapterSubmitInputSchema.parse({ chapterIds })
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/novels/${encodeURIComponent(novelId)}/chapters/submit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
  return chapterSubmitResultSchema.parse(raw)
}

export async function reorderStudioChapters(
  novelId: string,
  order: string[]
): Promise<void> {
  const payload = chapterOrderInputSchema.parse({ order })
  await studioNovelsRequest<void>(
    `/api/v1/novels/${encodeURIComponent(novelId)}/chapters/order`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
}

export async function getStudioChapterDetail(
  chapterId: string
): Promise<StudioChapterDetail> {
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}`,
    {
      fallbackError: t("studio.chapters.editor.errorTitle"),
    }
  )
  return studioChapterDetailSchema.parse(raw)
}

export async function updateStudioChapter(
  chapterId: string,
  input: ChapterUpdateInput
): Promise<ChapterUpdateResult> {
  const payload = chapterUpdateInputSchema.parse(input)
  const raw = await studioNovelsRequest<unknown>(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
  return chapterUpdateResultSchema.parse(raw)
}

export async function deleteStudioChapter(chapterId: string): Promise<void> {
  await studioNovelsRequest<void>(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}`,
    {
      method: "DELETE",
    }
  )
}

export async function withdrawStudioChapter(
  chapterId: string
): Promise<WithdrawResult> {
  const payload = withdrawInputSchema.parse({
    targetType: "chapter",
    targetId: chapterId,
  })
  const raw = await studioNovelsRequest<unknown>("/api/v1/studio/withdraw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return withdrawResultSchema.parse(raw)
}
