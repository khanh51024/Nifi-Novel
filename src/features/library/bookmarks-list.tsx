"use client"

import * as React from "react"
import Link from "next/link"
import {
  BookmarkIcon,
  ExternalLinkIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { FormField } from "@/components/common/form-field"
import { notify } from "@/components/common/notify"
import { formatDate, formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { parseLibraryProblem } from "@/features/library/library-api"
import type { Bookmark } from "@/lib/contracts/library"

export interface BookmarksListProps {
  initialBookmarks: Bookmark[]
}

export function BookmarksList({ initialBookmarks }: BookmarksListProps) {
  const [bookmarks, setBookmarks] = React.useState<Bookmark[]>(initialBookmarks)
  const [editingTarget, setEditingTarget] = React.useState<Bookmark | null>(
    null
  )
  const [noteInput, setNoteInput] = React.useState("")
  const [noteError, setNoteError] = React.useState<string | null>(null)
  const [savingNote, setSavingNote] = React.useState(false)

  const [deletingTarget, setDeletingTarget] = React.useState<Bookmark | null>(
    null
  )
  const [deleting, setDeleting] = React.useState(false)

  const grouped = React.useMemo(() => {
    const map = new Map<
      string,
      {
        novelId: string
        novel: Bookmark["novel"]
        items: Bookmark[]
      }
    >()

    for (const item of bookmarks) {
      const existing = map.get(item.novelId)
      if (existing) {
        existing.items.push(item)
      } else {
        map.set(item.novelId, {
          novelId: item.novelId,
          novel: item.novel,
          items: [item],
        })
      }
    }

    return [...map.values()]
  }, [bookmarks])

  const openEditDialog = (bookmark: Bookmark) => {
    setEditingTarget(bookmark)
    setNoteInput(bookmark.note ?? "")
    setNoteError(null)
  }

  const handleEditDialogOpenChange = (open: boolean) => {
    if (!open && !savingNote) {
      setEditingTarget(null)
      setNoteInput("")
      setNoteError(null)
    }
  }

  const handleSaveNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingTarget || savingNote) return

    const trimmed = noteInput.trim()
    if ([...trimmed].length > 300) {
      setNoteError(t("library.bookmarks.noteHint"))
      return
    }

    const nextNote = trimmed.length > 0 ? trimmed : null
    const targetId = editingTarget.id
    const snapshot = bookmarks

    setNoteError(null)
    setSavingNote(true)
    setBookmarks((prev) =>
      prev.map((item) =>
        item.id === targetId ? { ...item, note: nextNote } : item
      )
    )

    try {
      const response = await fetch(
        `/api/v1/me/bookmarks/${encodeURIComponent(targetId)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ note: nextNote }),
        }
      )

      if (!response.ok) {
        setBookmarks(snapshot)
        notify.fromProblem(
          await parseLibraryProblem(
            response,
            t("library.bookmarks.errorFallback")
          )
        )
        return
      }

      notify.success(t("library.bookmarks.noteSavedToast"))
      setEditingTarget(null)
      setNoteInput("")
    } catch {
      setBookmarks(snapshot)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setSavingNote(false)
    }
  }

  const handleDeleteBookmark = async () => {
    if (!deletingTarget || deleting) return

    const targetId = deletingTarget.id
    const snapshot = bookmarks
    setDeleting(true)
    setBookmarks((prev) => prev.filter((item) => item.id !== targetId))

    try {
      const response = await fetch(
        `/api/v1/me/bookmarks/${encodeURIComponent(targetId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )

      if (!response.ok) {
        setBookmarks(snapshot)
        notify.fromProblem(
          await parseLibraryProblem(
            response,
            t("library.bookmarks.errorFallback")
          )
        )
        return
      }

      notify.success(t("library.bookmarks.deletedToast"))
      setDeletingTarget(null)
    } catch {
      setBookmarks(snapshot)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setDeleting(false)
    }
  }

  const noteLength = [...noteInput.trim()].length

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("library.bookmarks.title")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {t("library.bookmarks.description")}
        </p>
      </div>

      {grouped.length === 0 ? (
        <EmptyState
          icon={<BookmarkIcon className="size-5" />}
          title={t("library.bookmarks.emptyTitle")}
          description={t("library.bookmarks.emptyDesc")}
          action={
            <Button asChild variant="primary">
              <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => (
            <Card key={group.novelId}>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <CardTitle className="font-heading text-lg font-semibold">
                  {group.novel ? (
                    <Link
                      href={`/truyen/${group.novel.slug}`}
                      prefetch={false}
                      className="underline-offset-4 hover:text-primary hover:underline"
                    >
                      {group.novel.title}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">
                      {t("library.bookmarks.removedNovelTitle")}
                    </span>
                  )}
                </CardTitle>

                <Badge variant="secondary" className="tabular-nums">
                  {t("library.bookmarks.countBadge", {
                    count: formatNumber(group.items.length),
                  })}
                </Badge>
              </CardHeader>

              <CardContent className="divide-y divide-border p-0">
                {group.items.map((item) => {
                  const chapterTitle =
                    item.chapter?.title ??
                    t("library.bookmarks.chapterFallbackTitle", {
                      number: formatNumber(item.chapter?.number ?? 1),
                    })
                  const openHref =
                    item.novel && item.chapter
                      ? `/truyen/${item.novel.slug}/chuong-${item.chapter.number}?p=${item.paragraphIndex}`
                      : null

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {item.chapter ? (
                            <span className="font-medium text-foreground">
                              {t("library.history.chapterLabel", {
                                number: formatNumber(item.chapter.number),
                                title: chapterTitle,
                              })}
                            </span>
                          ) : null}
                          <Badge variant="outline" className="h-5 px-2 text-[11px]">
                            {t("library.bookmarks.paragraphLabel", {
                              number: formatNumber(item.paragraphIndex + 1),
                            })}
                          </Badge>
                          <time dateTime={item.createdAt}>
                            {formatDate(item.createdAt, {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              timeZone: "Asia/Ho_Chi_Minh",
                            })}
                          </time>
                        </div>

                        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
                          “{item.excerpt}”
                        </p>

                        {item.note ? (
                          <p className="text-sm text-muted-foreground">
                            {item.note}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                        {openHref ? (
                          <Button asChild variant="primary" size="sm">
                            <Link href={openHref} prefetch={false}>
                              <ExternalLinkIcon
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              <span>{t("library.bookmarks.openAction")}</span>
                            </Link>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDialog(item)}
                        >
                          <PencilIcon aria-hidden="true" className="size-3.5" />
                          <span>{t("library.bookmarks.editNoteAction")}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDeletingTarget(item)}
                        >
                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                          <span>{t("library.bookmarks.deleteAction")}</span>
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={editingTarget !== null}
        onOpenChange={handleEditDialogOpenChange}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveNote} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("library.bookmarks.editDialogTitle")}</DialogTitle>
              <DialogDescription>
                {t("library.bookmarks.editDialogDesc")}
              </DialogDescription>
            </DialogHeader>

            {editingTarget ? (
              <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                “{editingTarget.excerpt}”
              </p>
            ) : null}

            <FormField
              label={t("library.bookmarks.noteLabel")}
              hint={t("library.bookmarks.noteHint")}
              error={noteError ?? undefined}
              counter={{ current: noteLength, max: 300 }}
            >
              <Textarea
                value={noteInput}
                onChange={(event) => {
                  setNoteInput(event.target.value)
                  if (noteError) setNoteError(null)
                }}
                placeholder={t("library.bookmarks.notePlaceholder")}
                rows={3}
                maxLength={320}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={savingNote}
                onClick={() => handleEditDialogOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button type="submit" variant="primary" loading={savingNote}>
                {t("library.bookmarks.saveNoteAction")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deletingTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeletingTarget(null)
        }}
        destructive
        title={t("library.bookmarks.deleteConfirmTitle")}
        description={t("library.bookmarks.deleteConfirmDesc")}
        confirmLabel={t("library.bookmarks.deleteConfirmButton")}
        loading={deleting}
        onConfirm={handleDeleteBookmark}
      />
    </div>
  )
}
