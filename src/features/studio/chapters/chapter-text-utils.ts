import "@/components/i18n/register-studio"

import { t } from "@/components/i18n/t"
import { sanitizeCommentText } from "@/lib/schemas/community"

export const CHAPTER_DRAFT_STORAGE_PREFIX = "nifinovel:studio:chapter-draft:"
export const LOCAL_IMPORT_THRESHOLD_BYTES = 1 * 1024 * 1024

export interface LocalChapterDraft {
  title: string
  label: string
  volume: string
  content: string
  savedAt: string
}

/**
 * Chuẩn hóa nội dung chương giống hệt `p5TextSchema` trên máy chủ:
 * `\r\n` / `\r` → `\n`, bỏ `\u061c`, loại ký tự điều khiển không hợp lệ.
 */
export function normalizeChapterText(value: string): string {
  return sanitizeCommentText(
    value.replace(/\r\n?/g, "\n").replace(/\u061c/gu, "")
  )
}

/**
 * Đếm ký tự theo mã điểm Unicode (`[...text].length`) sau chuẩn hóa dòng mới,
 * khớp chặt chẽ với kiểm tra độ dài 100.000 ký tự trên máy chủ.
 */
export function countChapterChars(value: string): number {
  return [...normalizeChapterText(value)].length
}

/**
 * Tách nội dung văn bản thuần thành các đoạn theo dòng trống để xem trước dạng đọc.
 * Luôn hiển thị dạng text thuần (không bao giờ dùng `dangerouslySetInnerHTML`).
 */
export function splitPlainTextParagraphs(content: string): string[] {
  const normalized = content.replace(/\r\n?/g, "\n").trim()
  if (!normalized) return []
  return normalized
    .split(/\n[ \t]*\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
}

export function formatChapterDisplayTitle(chapter: {
  number: number
  title: string | null
}): string {
  const trimmed = chapter.title?.trim()
  if (trimmed) return trimmed
  return t("studio.chapters.defaultTitle", { number: chapter.number })
}

export function buildChapterDraftKey(scope: string): string {
  return `${CHAPTER_DRAFT_STORAGE_PREFIX}${scope}`
}

export function readChapterDraft(scope: string): LocalChapterDraft | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(buildChapterDraftKey(scope))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LocalChapterDraft>
    if (
      typeof parsed.title !== "string" ||
      typeof parsed.label !== "string" ||
      typeof parsed.volume !== "string" ||
      typeof parsed.content !== "string" ||
      typeof parsed.savedAt !== "string"
    ) {
      return null
    }
    return {
      title: parsed.title,
      label: parsed.label,
      volume: parsed.volume,
      content: parsed.content,
      savedAt: parsed.savedAt,
    }
  } catch {
    return null
  }
}

export function writeChapterDraft(
  scope: string,
  draft: Omit<LocalChapterDraft, "savedAt"> & { savedAt?: string }
): LocalChapterDraft | null {
  if (typeof window === "undefined") return null
  const payload: LocalChapterDraft = {
    title: draft.title,
    label: draft.label,
    volume: draft.volume,
    content: draft.content,
    savedAt: draft.savedAt ?? new Date().toISOString(),
  }
  try {
    window.localStorage.setItem(
      buildChapterDraftKey(scope),
      JSON.stringify(payload)
    )
    return payload
  } catch {
    return null
  }
}

export function clearChapterDraft(scope: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(buildChapterDraftKey(scope))
  } catch {
    // Bỏ qua lỗi bộ nhớ riêng tư / hạn mức
  }
}

export async function decodeUtf8TextFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  return new TextDecoder("utf-8", { fatal: true }).decode(buffer)
}
