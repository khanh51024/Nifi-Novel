"use client"

import { BookmarkCheckIcon, BookmarkIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

export interface BookmarkButtonProps {
  isBookmarked?: boolean
  onOpenBookmark: () => void
  compact?: boolean
}

export function BookmarkButton({
  isBookmarked = false,
  onOpenBookmark,
  compact = false,
}: BookmarkButtonProps) {
  return (
    <Button
      type="button"
      variant={isBookmarked ? "secondary" : "ghost"}
      size={compact ? "sm" : "icon"}
      aria-label={t("reader.bookmarkButton")}
      onClick={onOpenBookmark}
      className="min-h-9 min-w-9 text-current hover:bg-current/10"
    >
      {isBookmarked ? (
        <BookmarkCheckIcon aria-hidden="true" className="size-4" />
      ) : (
        <BookmarkIcon aria-hidden="true" className="size-4" />
      )}
      {compact ? (
        <span className="hidden sm:inline">
          {t("reader.bookmarkButtonShort")}
        </span>
      ) : (
        <span className="sr-only">{t("reader.bookmarkButton")}</span>
      )}
    </Button>
  )
}
