import { formatNumber, t } from "@/components/i18n/t"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export function formatChapterHeading(
  chapter: Pick<ChapterPayload["chapter"], "number" | "label" | "title">
): string {
  const prefix =
    chapter.label?.trim() ||
    t("reader.chapterPrefix", { number: formatNumber(chapter.number) })
  const title = chapter.title.trim()
  if (!title) return prefix

  const normalizedTitle = title.toLowerCase()
  const normalizedPrefix = prefix.toLowerCase()
  const defaultPrefix = `chương ${chapter.number}`
  if (normalizedTitle === normalizedPrefix || normalizedTitle === defaultPrefix) {
    return prefix
  }
  if (
    normalizedTitle.startsWith(`${normalizedPrefix}:`) ||
    normalizedTitle.startsWith(`${defaultPrefix}:`)
  ) {
    return title
  }
  return t("reader.chapterLabelWithTitle", { prefix, title })
}
