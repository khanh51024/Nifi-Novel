import { TranslationStatus } from "@/features/reader/translation-status"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export interface TranslationLabelProps {
  chapterId: string
  novelId: string
  novelSlug: string
  novelTitle: string
  chapterNumber: number
  chapterCharCount: number
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  totalParagraphs: number
}

export function TranslationLabel({
  chapterId,
  novelId,
  novelSlug,
  novelTitle,
  chapterNumber,
  chapterCharCount,
  sourceLang,
  totalParagraphs,
}: TranslationLabelProps) {
  if (sourceLang === "vi") {
    return null
  }

  return (
    <TranslationStatus
      chapterId={chapterId}
      novelId={novelId}
      novelSlug={novelSlug}
      novelTitle={novelTitle}
      chapterNumber={chapterNumber}
      chapterCharCount={chapterCharCount}
      sourceLang={sourceLang}
      totalParagraphs={totalParagraphs}
    />
  )
}
