import { TranslationStatus } from "@/features/reader/translation-status"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export interface TranslationLabelProps {
  chapterId: string
  novelSlug: string
  chapterNumber: number
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  totalParagraphs: number
}

export function TranslationLabel({
  chapterId,
  novelSlug,
  chapterNumber,
  sourceLang,
  totalParagraphs,
}: TranslationLabelProps) {
  if (sourceLang === "vi") {
    return null
  }

  return (
    <TranslationStatus
      chapterId={chapterId}
      novelSlug={novelSlug}
      chapterNumber={chapterNumber}
      sourceLang={sourceLang}
      totalParagraphs={totalParagraphs}
    />
  )
}
