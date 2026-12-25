"use client"

import * as React from "react"
import { BookOpenIcon, FlagIcon, SparklesIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { ProgressBar } from "@/components/common/progress-bar"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatChapterHeading } from "@/features/reader/chapter-heading"
import { useChapterSession } from "@/features/reader/reader-session-store"
import { TranslateButton } from "@/features/reader/translate-button"
import {
  useReaderChapterData,
  useReaderTranslationActions,
  useTranslationStreamStore,
} from "@/features/reader/use-translation-stream"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export interface TranslationStatusProps {
  chapterId: string
  novelSlug: string
  chapterNumber: number
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  totalParagraphs: number
  initialTranslation?: ChapterPayload["translation"]
}

/**
 * Displays the AI translation badge, stale/outdated warnings, live streaming progress,
 * busy polling notice, §12.1 error banners, and re-translate / feedback triggers.
 */
export function TranslationStatus({
  chapterId,
  novelSlug,
  chapterNumber,
  sourceLang,
  totalParagraphs,
  initialTranslation: initialTranslationProp,
}: TranslationStatusProps) {
  const { isAuthenticated, canRetranslate } = useChapterSession(chapterId)
  const chapterData = useReaderChapterData()
  const actions = useReaderTranslationActions()
  const stream = useTranslationStreamStore()
  const initialTranslation =
    initialTranslationProp !== undefined
      ? initialTranslationProp
      : chapterData.initialTranslation

  if (sourceLang === "vi") {
    return null
  }

  const isStreamSynced = stream.chapterId === chapterId
  const phase = isStreamSynced
    ? stream.phase
    : initialTranslation?.status === "done"
      ? "done"
      : initialTranslation?.status === "failed"
        ? "error"
        : "idle"

  const translationId = isStreamSynced
    ? stream.translationId
    : (initialTranslation?.id ?? null)

  const paragraphs = isStreamSynced
    ? stream.paragraphs
    : (initialTranslation?.paragraphs ?? {})
  const translatedCount = Object.keys(paragraphs).length
  const targetTotal = Math.max(
    1,
    isStreamSynced
      ? stream.totalParagraphs || totalParagraphs
      : (initialTranslation?.totalParagraphs ?? totalParagraphs)
  )

  const draftCount = isStreamSynced
    ? Object.keys(stream.draftParagraphs).length
    : 0

  const isSourceOutdated = isStreamSynced
    ? stream.isSourceOutdated
    : initialTranslation
      ? initialTranslation.isSourceOutdated
      : false
  const isStale = isStreamSynced
    ? stream.isStale
    : initialTranslation
      ? initialTranslation.isStale
      : false

  const isRetranslating = isStreamSynced ? stream.isRetranslating : false
  const retryAfterSec = isStreamSynced ? stream.retryAfterSec : null
  const retryable = isStreamSynced
    ? stream.retryable
    : initialTranslation?.status === "failed"
  const errorCode = isStreamSynced ? stream.errorCode : null
  const errorMessage = isStreamSynced ? stream.errorMessage : null
  const announcement = isStreamSynced ? stream.announcement : ""

  const hasTranslationStarted =
    initialTranslation !== null ||
    phase === "streaming" ||
    phase === "busy" ||
    phase === "done" ||
    translatedCount > 0

  return (
    <div className="space-y-3">
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {!hasTranslationStarted ? (
        <>
          <InlineAlert
            variant="info"
            title={t("reader.noTranslationTitle")}
            description={
              isAuthenticated
                ? t("reader.noTranslationDesc")
                : t("reader.translate.guestHint")
            }
            action={
              <TranslateButton
                mode={isAuthenticated ? "start" : "guest"}
                novelSlug={novelSlug}
                chapterNumber={chapterNumber}
                onStart={() =>
                  actions.startTranslation({
                    translationId: null,
                    force: false,
                  })
                }
              />
            }
          />

          {errorMessage ? (
            <InlineAlert
              variant={
                errorCode === "QUOTA_EXCEEDED" || errorCode === "FORBIDDEN"
                  ? "warning"
                  : "error"
              }
              description={errorMessage}
              action={
                retryable && isAuthenticated ? (
                  <TranslateButton
                    mode="start"
                    novelSlug={novelSlug}
                    chapterNumber={chapterNumber}
                    onStart={() =>
                      actions.startTranslation({
                        translationId: null,
                        force: false,
                      })
                    }
                  />
                ) : undefined
              }
            />
          ) : null}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="gap-1.5">
                <SparklesIcon aria-hidden="true" className="size-3.5" />
                <span>{t("reader.aiTranslationBadge")}</span>
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {translationId && translatedCount > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => actions.openFeedbackDialog()}
                  className="border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
                >
                  <FlagIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("reader.feedback.triggerButton")}</span>
                </Button>
              ) : null}

              {canRetranslate && phase !== "streaming" && phase !== "busy" ? (
                <TranslateButton
                  mode="retranslate"
                  novelSlug={novelSlug}
                  chapterNumber={chapterNumber}
                  onConfirmRetranslate={() =>
                    actions.startTranslation({
                      translationId: null,
                      force: true,
                    })
                  }
                />
              ) : null}
            </div>
          </div>

          {isSourceOutdated ? (
            <InlineAlert
              variant="warning"
              title={t("reader.supersededTitle")}
              description={t("reader.supersededDesc")}
            />
          ) : isStale ? (
            <InlineAlert
              variant="warning"
              title={t("reader.staleGlossaryTitle")}
              description={t("reader.staleGlossaryDesc")}
            />
          ) : null}

          {phase === "streaming" ? (
            <InlineAlert
              variant="info"
              title={t("reader.translate.streamingTitle")}
              description={
                <div className="space-y-2">
                  {isRetranslating ? (
                    <p>
                      {t("reader.translate.retranslatingBanner", {
                        done: formatNumber(draftCount),
                        total: formatNumber(targetTotal),
                      })}
                    </p>
                  ) : null}
                  <ProgressBar
                    value={isRetranslating ? draftCount : translatedCount}
                    max={targetTotal}
                    label={t("reader.translate.streamingProgress", {
                      done: formatNumber(
                        isRetranslating ? draftCount : translatedCount
                      ),
                      total: formatNumber(targetTotal),
                    })}
                  />
                </div>
              }
            />
          ) : null}

          {phase === "busy" ? (
            <InlineAlert
              variant="info"
              title={t("reader.translate.busyTitle")}
              description={t("reader.translate.busyDesc", {
                seconds: formatNumber(retryAfterSec ?? 3),
              })}
            />
          ) : null}

          {phase === "idle" && initialTranslation?.status === "processing" ? (
            <InlineAlert
              variant="info"
              title={t("reader.processingTitle")}
              description={t("reader.processingDesc", {
                done: formatNumber(translatedCount),
                total: formatNumber(targetTotal),
              })}
              action={
                <TranslateButton
                  mode={isAuthenticated ? "continue" : "guest"}
                  novelSlug={novelSlug}
                  chapterNumber={chapterNumber}
                  onStart={() =>
                    actions.startTranslation({
                      translationId,
                      force: false,
                    })
                  }
                />
              }
            />
          ) : null}

          {phase === "error" || (phase === "done" && errorMessage !== null) ? (
            <InlineAlert
              variant={
                errorCode === "QUOTA_EXCEEDED" ||
                errorCode === "FORBIDDEN" ||
                translatedCount > 0
                  ? "warning"
                  : "error"
              }
              title={
                phase === "error" && translatedCount > 0
                  ? t("reader.processingTitle")
                  : undefined
              }
              description={
                errorMessage ??
                (translatedCount > 0
                  ? t("reader.processingDesc", {
                      done: formatNumber(translatedCount),
                      total: formatNumber(targetTotal),
                    })
                  : t("reader.failedTranslationDesc"))
              }
              action={
                phase === "error" && retryable ? (
                  <TranslateButton
                    mode={
                      !isAuthenticated
                        ? "guest"
                        : translatedCount > 0
                          ? "continue"
                          : "start"
                    }
                    novelSlug={novelSlug}
                    chapterNumber={chapterNumber}
                    onStart={() =>
                      actions.startTranslation({
                        translationId: translatedCount > 0 ? translationId : null,
                        force: false,
                      })
                    }
                  />
                ) : undefined
              }
            />
          ) : null}
        </>
      )}
    </div>
  )
}

export interface ChapterHeadingSlotProps {
  chapterId: string
  chapterNumber: number
  chapterLabel: string | null
  originalHeading: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  children: React.ReactNode
}

/**
 * Keeps server-rendered heading untouched when no live translation title update exists;
 * smoothly updates the chapter heading when a streamed `title` event arrives.
 */
export function ChapterHeadingSlot({
  chapterId,
  chapterNumber,
  chapterLabel,
  originalHeading,
  sourceLang,
  children,
}: ChapterHeadingSlotProps) {
  const streamChapterId = useTranslationStreamStore((s) => s.chapterId)
  const hasLiveProse = useTranslationStreamStore((s) => s.hasLiveProse)
  const liveTitle = useTranslationStreamStore((s) => s.title)

  if (
    sourceLang === "vi" ||
    streamChapterId !== chapterId ||
    !hasLiveProse ||
    !liveTitle?.trim()
  ) {
    return <>{children}</>
  }

  const translatedHeading = formatChapterHeading({
    number: chapterNumber,
    label: chapterLabel,
    title: liveTitle,
  })
  const hasDistinct = translatedHeading !== originalHeading

  if (!hasDistinct) {
    return <span lang="vi">{translatedHeading}</span>
  }

  return (
    <>
      <span data-reader-part="original" lang={sourceLang} className="block">
        {originalHeading}
      </span>
      <span data-reader-part="translation" lang="vi" className="block">
        {translatedHeading}
      </span>
    </>
  )
}

export interface ChapterProseSlotProps {
  chapterId: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
}

interface ReaderParagraphGroupProps {
  index: number
  original: string
  translated: string | undefined
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  isStreaming: boolean
}

const ReaderParagraphGroup = React.memo(function ReaderParagraphGroup({
  index,
  original,
  translated,
  sourceLang,
  isStreaming,
}: ReaderParagraphGroupProps) {
  const hasTranslatedParagraph =
    typeof translated === "string" && translated.length > 0

  return (
    <div className="reader-paragraph-group">
      <p
        data-paragraph-index={index}
        data-reader-part="original"
        data-fallback-original={!hasTranslatedParagraph ? "true" : undefined}
        lang={sourceLang}
        className="reader-paragraph"
      >
        {original}
      </p>
      {hasTranslatedParagraph ? (
        <p
          data-paragraph-index={index}
          data-reader-part="translation"
          lang="vi"
          className="reader-paragraph"
        >
          {translated}
        </p>
      ) : isStreaming ? (
        <div
          aria-hidden="true"
          data-reader-part="translation-placeholder"
          className="reader-translation-placeholder mt-1.5 h-5 w-4/5 rounded bg-current/10 motion-safe:animate-pulse"
        />
      ) : null}
    </div>
  )
})

/**
 * Renders chapter paragraphs from ReaderChapterDataContext (single RSC copy on ReaderShell)
 * for SSR and initial hydration, and switches seamlessly to frame-batched live prose
 * during streaming without remounting existing paragraph nodes.
 */
export const ChapterProseSlot = React.memo(function ChapterProseSlot({
  chapterId,
  sourceLang,
}: ChapterProseSlotProps) {
  const { originalParagraphs, initialTranslation } = useReaderChapterData()
  const streamChapterId = useTranslationStreamStore((s) => s.chapterId)
  const hasLiveProse = useTranslationStreamStore((s) => s.hasLiveProse)
  const streamParagraphs = useTranslationStreamStore((s) => s.paragraphs)
  const phase = useTranslationStreamStore((s) => s.phase)

  if (originalParagraphs.length === 0) {
    return (
      <EmptyState
        icon={<BookOpenIcon className="size-5" />}
        title={t("reader.emptyChapterTitle")}
        description={t("reader.emptyChapterDesc")}
      />
    )
  }

  const isLiveForChapter =
    sourceLang !== "vi" && streamChapterId === chapterId && hasLiveProse
  const activeTranslatedParagraphs =
    sourceLang === "vi"
      ? null
      : isLiveForChapter
        ? streamParagraphs
        : (initialTranslation?.paragraphs ?? null)
  const isStreaming =
    isLiveForChapter && (phase === "streaming" || phase === "busy")

  return (
    <div className="reader-prose">
      {originalParagraphs.map((paragraph, index) => (
        <ReaderParagraphGroup
          key={index}
          index={index}
          original={paragraph}
          translated={activeTranslatedParagraphs?.[String(index)]}
          sourceLang={sourceLang}
          isStreaming={isStreaming}
        />
      ))}
    </div>
  )
})
