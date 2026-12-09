"use client"

import * as React from "react"
import Link from "next/link"
import { BookmarkCheckIcon, BookmarkIcon, LogInIcon } from "lucide-react"

import { FormField } from "@/components/common/form-field"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { parseReaderProblem } from "@/features/reader/reader-api"
import {
  useChapterSession,
  useReaderSessionStore,
} from "@/features/reader/reader-session-store"
import { bookmarkSchema } from "@/lib/contracts/library"

export interface BookmarkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  novelId: string
  novelSlug: string
  novelTitle: string
  chapterId: string
  chapterNumber: number
  chapterTitle: string
  paragraphIndex: number
  excerpt: string
}

function clampExcerpt(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ")
  if (!clean) return "…"
  return [...clean].slice(0, 80).join("")
}

export function BookmarkDialog({
  open,
  onOpenChange,
  novelId,
  novelSlug,
  novelTitle,
  chapterId,
  chapterNumber,
  chapterTitle,
  paragraphIndex,
  excerpt,
}: BookmarkDialogProps) {
  const { isAuthenticated } = useChapterSession(chapterId)
  const addBookmark = useReaderSessionStore((state) => state.addBookmark)
  const removeBookmark = useReaderSessionStore((state) => state.removeBookmark)

  const [note, setNote] = React.useState("")
  const [noteError, setNoteError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const handleDialogOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setNote("")
        setNoteError(null)
      }
      onOpenChange(nextOpen)
    },
    [onOpenChange]
  )

  const trimmedExcerpt = clampExcerpt(excerpt || chapterTitle)
  const noteLength = [...note.trim()].length
  const signInHref = `/dang-nhap?next=${encodeURIComponent(
    `/truyen/${novelSlug}/chuong-${chapterNumber}`
  )}`

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending) return

    const trimmedNote = note.trim()
    if ([...trimmedNote].length > 300) {
      setNoteError(t("reader.bookmarkNoteHint"))
      return
    }

    setNoteError(null)
    setIsPending(true)

    const optimisticId = `optimistic-${Date.now()}`
    addBookmark(chapterId, {
      id: optimisticId,
      novelId,
      chapterId,
      novel: { id: novelId, slug: novelSlug, title: novelTitle, coverUrl: null },
      chapter: { number: chapterNumber, title: chapterTitle },
      paragraphIndex,
      excerpt: trimmedExcerpt,
      note: trimmedNote || null,
      createdAt: new Date().toISOString(),
    })

    try {
      const response = await fetch("/api/v1/me/bookmarks", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chapterId,
          paragraphIndex,
          excerpt: trimmedExcerpt,
          note: trimmedNote ? trimmedNote : null,
        }),
      })

      if (!response.ok) {
        removeBookmark(chapterId, optimisticId)
        const problem = await parseReaderProblem(
          response,
          t("reader.bookmarkErrorFallback")
        )
        notify.fromProblem(problem)
        return
      }

      try {
        const json: unknown = await response.json()
        const parsed = bookmarkSchema.safeParse(json)
        if (parsed.success) {
          removeBookmark(chapterId, optimisticId)
          addBookmark(chapterId, parsed.data)
        }
      } catch {
        // Keep optimistic bookmark if 201 body is empty.
      }

      notify.success(
        t("reader.bookmarkSuccess", {
          number: formatNumber(paragraphIndex + 1),
        })
      )
      setNote("")
      setNoteError(null)
      handleDialogOpenChange(false)
    } catch {
      removeBookmark(chapterId, optimisticId)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-md">
        {!isAuthenticated ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("reader.bookmarkGuestTitle")}</DialogTitle>
              <DialogDescription>
                {t("reader.bookmarkGuestDesc")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleDialogOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button asChild variant="primary">
                <Link href={signInHref}>
                  <LogInIcon aria-hidden="true" className="size-4" />
                  <span>{t("reader.bookmarkGuestCta")}</span>
                </Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("reader.bookmarkDialogTitle")}</DialogTitle>
              <DialogDescription>
                {t("reader.bookmarkDialogDesc")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <p className="text-xs font-semibold text-primary">
                {t("reader.bookmarkParagraphLabel", {
                  number: formatNumber(paragraphIndex + 1),
                })}
              </p>
              <p className="line-clamp-3 text-muted-foreground">
                “{trimmedExcerpt}”
              </p>
            </div>

            <FormField
              label={t("reader.bookmarkNoteLabel")}
              requirementHint="optional"
              hint={t("reader.bookmarkNoteHint")}
              error={noteError ?? undefined}
              counter={{ current: noteLength, max: 300 }}
            >
              <Textarea
                value={note}
                onChange={(event) => {
                  setNote(event.target.value)
                  if (noteError) setNoteError(null)
                }}
                placeholder={t("reader.bookmarkNotePlaceholder")}
                rows={3}
                maxLength={320}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => handleDialogOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button type="submit" variant="primary" loading={isPending}>
                {t("reader.bookmarkSubmit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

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
