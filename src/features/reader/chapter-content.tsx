import { BookOpenIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { t } from "@/components/i18n/t"
import { formatChapterHeading } from "@/features/reader/chapter-heading"
import { TranslationLabel } from "@/features/reader/translation-label"
import {
  ChapterHeadingSlot,
  ChapterProseSlot,
} from "@/features/reader/translation-status"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export { formatChapterHeading }

export interface ChapterContentProps {
  payload: ChapterPayload
}

export function ChapterContent({ payload }: ChapterContentProps) {
  const { novel, chapter, translation } = payload
  const hasTranslation = novel.sourceLang !== "vi" && translation !== null
  const originalHeading = formatChapterHeading(chapter)
  const translatedHeading =
    translation?.title?.trim()
      ? formatChapterHeading({
          number: chapter.number,
          label: chapter.label,
          title: translation.title,
        })
      : originalHeading
  const hasDistinctTranslationTitle =
    hasTranslation && translatedHeading !== originalHeading

  return (
    <article
      aria-label={t("reader.articleAria")}
      className="reader-container mx-auto w-full px-4 py-8 sm:px-6 sm:py-10"
    >
      <header className="mb-8 space-y-4 border-b border-[var(--reader-border)] pb-6">
        <p className="text-sm font-medium text-[var(--reader-muted-fg)]">
          {novel.title}
        </p>

        <h1 className="font-heading text-2xl font-bold tracking-tight sm:text-3xl">
          <ChapterHeadingSlot
            chapterId={chapter.id}
            chapterNumber={chapter.number}
            chapterLabel={chapter.label}
            originalHeading={originalHeading}
            sourceLang={novel.sourceLang}
          >
            {hasDistinctTranslationTitle ? (
              <>
                <span
                  data-reader-part="original"
                  lang={novel.sourceLang}
                  className="block"
                >
                  {originalHeading}
                </span>
                <span data-reader-part="translation" lang="vi" className="block">
                  {translatedHeading}
                </span>
              </>
            ) : (
              <span lang={hasTranslation ? "vi" : novel.sourceLang}>
                {translatedHeading}
              </span>
            )}
          </ChapterHeadingSlot>
        </h1>

        <TranslationLabel
          chapterId={chapter.id}
          novelSlug={novel.slug}
          chapterNumber={chapter.number}
          sourceLang={novel.sourceLang}
          totalParagraphs={chapter.paragraphs.length}
          translation={translation}
        />
      </header>

      <ChapterProseSlot
        chapterId={chapter.id}
        sourceLang={novel.sourceLang}
        originalParagraphs={chapter.paragraphs}
      >
        {chapter.paragraphs.length === 0 ? (
          <EmptyState
            icon={<BookOpenIcon className="size-5" />}
            title={t("reader.emptyChapterTitle")}
            description={t("reader.emptyChapterDesc")}
          />
        ) : (
          <div className="reader-prose">
            {chapter.paragraphs.map((paragraph, index) => {
              const translatedParagraph = hasTranslation
                ? translation.paragraphs[String(index)]
                : undefined
              const hasTranslatedParagraph =
                typeof translatedParagraph === "string" &&
                translatedParagraph.length > 0

              return (
                <div key={index} className="reader-paragraph-group">
                  <p
                    data-paragraph-index={index}
                    data-reader-part="original"
                    data-fallback-original={
                      !hasTranslation || !hasTranslatedParagraph
                        ? "true"
                        : undefined
                    }
                    lang={novel.sourceLang}
                    className="reader-paragraph"
                  >
                    {paragraph}
                  </p>
                  {hasTranslatedParagraph ? (
                    <p
                      data-paragraph-index={index}
                      data-reader-part="translation"
                      lang="vi"
                      className="reader-paragraph"
                    >
                      {translatedParagraph}
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </ChapterProseSlot>
    </article>
  )
}
