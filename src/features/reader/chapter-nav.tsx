"use client"

import type * as React from "react"
import Link from "next/link"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  Volume2Icon,
} from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { BookmarkButton } from "@/features/reader/bookmark-button"

export interface ChapterNavProps {
  novelSlug: string
  prevNumber: number | null
  nextNumber: number | null
  barsVisible: boolean
  isActiveParagraphBookmarked: boolean
  ttsSupported?: boolean
  isTtsActive?: boolean
  ttsButtonRef?: React.Ref<HTMLButtonElement>
  onRevealBars: () => void
  onOpenBookmark: () => void
  onToggleTts?: () => void
}

export function ChapterInlineNav({
  novelSlug,
  prevNumber,
  nextNumber,
}: Pick<ChapterNavProps, "novelSlug" | "prevNumber" | "nextNumber">) {
  return (
    <nav
      aria-label={t("reader.toolbarBottomAria")}
      className="reader-container mx-auto mt-4 mb-10 flex w-full flex-wrap items-center justify-between gap-3 border-t border-[var(--reader-border)] px-4 pt-6 sm:px-6"
    >
      {prevNumber !== null ? (
        <Button
          asChild
          variant="outline"
          size="lg"
          className="min-w-36 border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
        >
          <Link href={`/truyen/${novelSlug}/chuong-${prevNumber}`}>
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
            <span>{t("reader.prevChapter")}</span>
          </Link>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled
          className="min-w-36 border-[var(--reader-border)] bg-transparent text-current"
        >
          <ChevronLeftIcon aria-hidden="true" className="size-4" />
          <span>{t("reader.noPrevChapter")}</span>
        </Button>
      )}

      {nextNumber !== null ? (
        <Button asChild variant="primary" size="lg" className="min-w-36">
          <Link href={`/truyen/${novelSlug}/chuong-${nextNumber}`} prefetch>
            <span>{t("reader.nextChapter")}</span>
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </Link>
        </Button>
      ) : (
        <Button type="button" variant="secondary" size="lg" disabled className="min-w-36">
          <span>{t("reader.noNextChapter")}</span>
          <ChevronRightIcon aria-hidden="true" className="size-4" />
        </Button>
      )}
    </nav>
  )
}

export function ChapterNavBar({
  novelSlug,
  prevNumber,
  nextNumber,
  barsVisible,
  isActiveParagraphBookmarked,
  ttsSupported = false,
  isTtsActive = false,
  ttsButtonRef,
  onRevealBars,
  onOpenBookmark,
  onToggleTts,
}: ChapterNavProps) {
  const hidden = !barsVisible || isTtsActive

  return (
    <div
      role="region"
      aria-label={t("reader.toolbarBottomAria")}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      onFocusCapture={onRevealBars}
      className={`reader-surface reader-bar-transition fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur-sm transition-all duration-200 ${
        !hidden
          ? "translate-y-0 opacity-100"
          : "translate-y-full opacity-0 pointer-events-none"
      }`}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-1.5 px-3 sm:px-4">
        {prevNumber !== null ? (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="min-h-9 px-2.5 text-current hover:bg-current/10"
          >
            <Link href={`/truyen/${novelSlug}/chuong-${prevNumber}`}>
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
              <span>{t("reader.prevChapter")}</span>
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled
            className="min-h-9 px-2.5 text-current"
          >
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
            <span className="sr-only sm:not-sr-only">
              {t("reader.prevChapter")}
            </span>
          </Button>
        )}

        <div className="flex items-center gap-1">
          {ttsSupported ? (
            <Button
              ref={ttsButtonRef}
              type="button"
              variant={isTtsActive ? "secondary" : "ghost"}
              size="icon"
              aria-label={
                isTtsActive
                  ? t("tts.listenActiveButton")
                  : t("tts.listenButton")
              }
              aria-pressed={isTtsActive}
              onClick={onToggleTts}
              className="min-h-9 min-w-9 text-current hover:bg-current/10"
            >
              <Volume2Icon aria-hidden="true" className="size-4" />
            </Button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("reader.commentsButton")}
            onClick={() => {
              const target = document.getElementById("comments-section")
              if (!target) return
              const reducedMotion = window.matchMedia?.(
                "(prefers-reduced-motion: reduce)"
              ).matches
              target.scrollIntoView({
                behavior: reducedMotion ? "auto" : "smooth",
                block: "start",
              })
            }}
            className="min-h-9 min-w-9 text-current hover:bg-current/10"
          >
            <MessageSquareIcon aria-hidden="true" className="size-4" />
          </Button>

          <BookmarkButton
            compact
            isBookmarked={isActiveParagraphBookmarked}
            onOpenBookmark={onOpenBookmark}
          />
        </div>

        {nextNumber !== null ? (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="min-h-9 px-2.5 font-semibold text-current hover:bg-current/10"
          >
            <Link href={`/truyen/${novelSlug}/chuong-${nextNumber}`} prefetch>
              <span>{t("reader.nextChapter")}</span>
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled
            className="min-h-9 px-2.5 text-current"
          >
            <span className="sr-only sm:not-sr-only">
              {t("reader.nextChapter")}
            </span>
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </Button>
        )}
      </div>
    </div>
  )
}
