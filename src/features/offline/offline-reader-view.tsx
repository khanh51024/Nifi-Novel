"use client"

import "@/components/i18n/register-offline"
import * as React from "react"
import { ArrowLeftIcon, MinusIcon, PlusIcon } from "lucide-react"

import { useTheme } from "@/components/common/theme-provider"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import type { OfflineChapterRecord } from "@/features/offline/offline-db"
import { formatChapterHeading } from "@/features/reader/chapter-heading"
import {
  applyReaderSettingsToElement,
  useReaderSettingsStore,
} from "@/features/reader/reader-settings-store"
import type { ReaderSettings } from "@/lib/contracts/library"
import "@/features/reader/reader.css"

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

const MIN_FONT_SIZE = 14
const MAX_FONT_SIZE = 32

const THEME_OPTIONS: ReadonlyArray<{
  value: "light" | "sepia" | "dark"
  labelKey:
    | "offline.page.themeLight"
    | "offline.page.themeSepia"
    | "offline.page.themeDark"
}> = [
  { value: "light", labelKey: "offline.page.themeLight" },
  { value: "sepia", labelKey: "offline.page.themeSepia" },
  { value: "dark", labelKey: "offline.page.themeDark" },
]

const DISPLAY_LANG_OPTIONS: ReadonlyArray<{
  value: ReaderSettings["displayLanguage"]
  labelKey:
    | "offline.page.displayLangTranslation"
    | "offline.page.displayLangOriginal"
    | "offline.page.displayLangBilingual"
}> = [
  { value: "translation", labelKey: "offline.page.displayLangTranslation" },
  { value: "original", labelKey: "offline.page.displayLangOriginal" },
  { value: "bilingual", labelKey: "offline.page.displayLangBilingual" },
]

export interface OfflineReaderViewProps {
  chapter: OfflineChapterRecord
  onBack: () => void
}

export function OfflineReaderView({ chapter, onBack }: OfflineReaderViewProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const settings = useReaderSettingsStore((state) => state.settings)
  const updateSettings = useReaderSettingsStore((state) => state.updateSettings)
  const markHydrated = useReaderSettingsStore((state) => state.markHydrated)
  const { resolvedTheme, setTheme } = useTheme()

  const hasTranslation =
    chapter.sourceLang !== "vi" && chapter.translation !== null

  const effectiveTheme: ReaderSettings["theme"] =
    settings.theme === "system" ? resolvedTheme : settings.theme

  useIsomorphicLayoutEffect(() => {
    useReaderSettingsStore.persist.rehydrate()
    markHydrated()
  }, [markHydrated])

  React.useEffect(() => {
    applyReaderSettingsToElement(
      rootRef.current,
      { ...settings, theme: effectiveTheme },
      {
        isVietnameseSource: chapter.sourceLang === "vi",
        hasTranslation,
      }
    )
  }, [chapter.sourceLang, effectiveTheme, hasTranslation, settings])

  const originalHeading = formatChapterHeading({
    number: chapter.chapterNumber,
    label: chapter.chapterLabel,
    title: chapter.chapterTitle,
  })
  const translatedHeading =
    hasTranslation && chapter.translation?.title?.trim()
      ? formatChapterHeading({
          number: chapter.chapterNumber,
          label: chapter.chapterLabel,
          title: chapter.translation.title,
        })
      : originalHeading
  const hasDistinctTranslationTitle =
    hasTranslation && translatedHeading !== originalHeading

  const effectiveDisplayLang: ReaderSettings["displayLanguage"] =
    chapter.sourceLang === "vi" || !hasTranslation
      ? "original"
      : settings.displayLanguage

  const hasUntranslatedParagraphs =
    !hasTranslation ||
    chapter.paragraphs.some((_, index) => {
      const translated = chapter.translation?.paragraphs[String(index)]
      return typeof translated !== "string" || translated.length === 0
    })

  useCjkFonts(
    chapter.sourceLang === "zh" &&
      (effectiveDisplayLang !== "translation" || hasUntranslatedParagraphs)
  )

  const handleSelectTheme = (nextTheme: "light" | "sepia" | "dark") => {
    updateSettings({ theme: nextTheme })
    setTheme(nextTheme)
  }

  return (
    <div
      ref={rootRef}
      data-reader-root="true"
      data-offline-reader="true"
      data-source-lang={chapter.sourceLang}
      data-has-translation={hasTranslation ? "true" : "false"}
      data-reader-theme={effectiveTheme}
      data-reader-font={settings.fontFamily}
      data-content-width={settings.contentWidth}
      data-text-align={settings.textAlign}
      data-indent={settings.indentFirstLine ? "true" : "false"}
      data-display-lang={effectiveDisplayLang}
      className="min-h-[calc(100vh-3.5rem)] pb-20"
    >
      <div
        role="region"
        aria-label={t("offline.page.offlineControlsAria")}
        className="reader-surface sticky top-14 z-30 border-b backdrop-blur-sm"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="min-h-9 gap-1.5 text-current hover:bg-current/10"
          >
            <ArrowLeftIcon aria-hidden="true" className="size-4" />
            <span>{t("offline.page.backToList")}</span>
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t("offline.page.fontSizeLabel", {
                size: formatNumber(settings.fontSize),
              })}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--reader-border)] p-0.5"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("offline.page.fontSizeDecrease")}
                disabled={settings.fontSize <= MIN_FONT_SIZE}
                onClick={() =>
                  updateSettings({
                    fontSize: Math.max(MIN_FONT_SIZE, settings.fontSize - 1),
                  })
                }
                className="min-h-8 min-w-8 text-current hover:bg-current/10"
              >
                <MinusIcon aria-hidden="true" className="size-3.5" />
              </Button>
              <span className="min-w-10 text-center text-xs font-semibold tabular-nums">
                {formatNumber(settings.fontSize)}px
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("offline.page.fontSizeIncrease")}
                disabled={settings.fontSize >= MAX_FONT_SIZE}
                onClick={() =>
                  updateSettings({
                    fontSize: Math.min(MAX_FONT_SIZE, settings.fontSize + 1),
                  })
                }
                className="min-h-8 min-w-8 text-current hover:bg-current/10"
              >
                <PlusIcon aria-hidden="true" className="size-3.5" />
              </Button>
            </div>

            <div
              role="group"
              aria-label={t("offline.page.themeLabel")}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--reader-border)] p-0.5"
            >
              {THEME_OPTIONS.map((opt) => {
                const active =
                  effectiveTheme === opt.value ||
                  (opt.value === "dark" && effectiveTheme === "oled")
                return (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={active ? "secondary" : "ghost"}
                    aria-pressed={active}
                    onClick={() => handleSelectTheme(opt.value)}
                    className="min-h-8 px-2 text-xs text-current hover:bg-current/10"
                  >
                    {t(opt.labelKey)}
                  </Button>
                )
              })}
            </div>

            {hasTranslation ? (
              <div
                role="group"
                aria-label={t("offline.page.displayLangLabel")}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--reader-border)] p-0.5"
              >
                {DISPLAY_LANG_OPTIONS.map((opt) => {
                  const active = effectiveDisplayLang === opt.value
                  return (
                    <Button
                      key={opt.value}
                      type="button"
                      size="sm"
                      variant={active ? "secondary" : "ghost"}
                      aria-pressed={active}
                      onClick={() =>
                        updateSettings({ displayLanguage: opt.value })
                      }
                      className="min-h-8 px-2 text-xs text-current hover:bg-current/10"
                    >
                      {t(opt.labelKey)}
                    </Button>
                  )
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <article
        aria-label={t("offline.page.readerArticleAria")}
        className="reader-container mx-auto w-full px-4 py-8 sm:px-6 sm:py-10"
      >
        <header className="mb-8 space-y-3 border-b border-[var(--reader-border)] pb-6">
          <p className="text-sm font-medium text-[var(--reader-muted-fg)]">
            {chapter.novelTitle}
          </p>
          <h1 className="font-heading text-2xl font-bold tracking-tight sm:text-3xl">
            {hasDistinctTranslationTitle ? (
              <>
                <span
                  data-reader-part="original"
                  lang={chapter.sourceLang}
                  className="block"
                >
                  {originalHeading}
                </span>
                <span data-reader-part="translation" lang="vi" className="block">
                  {translatedHeading}
                </span>
              </>
            ) : (
              <span lang={hasTranslation ? "vi" : chapter.sourceLang}>
                {translatedHeading}
              </span>
            )}
          </h1>
        </header>

        <div className="reader-prose">
          {chapter.paragraphs.map((paragraph, index) => {
            const translatedParagraph = hasTranslation
              ? chapter.translation?.paragraphs[String(index)]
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
                  lang={chapter.sourceLang}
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
      </article>
    </div>
  )
}
