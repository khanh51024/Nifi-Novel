"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { cn } from "cn"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  GripVerticalIcon,
  SaveIcon,
  XIcon,
} from "lucide-react"

import { Banner } from "@/components/common/banner"
import { IconButton } from "@/components/common/icon-button"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { StudioChapter } from "@/lib/contracts/studio"

import { ChapterStateBadge } from "./chapter-badges"
import { formatChapterDisplayTitle } from "./chapter-text-utils"
import {
  reorderStudioChapters,
  StudioNovelsApiError,
} from "./studio-chapters-api"

export interface ChapterReorderListProps {
  novelId: string
  initialChapters: StudioChapter[]
  onSaved: () => void
  onCancel: () => void
}

function moveItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list
  }
  const next = list.slice()
  const [removed] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, removed)
  return next
}

export function ChapterReorderList({
  novelId,
  initialChapters,
  onSaved,
  onCancel,
}: ChapterReorderListProps) {
  const [items, setItems] = React.useState<StudioChapter[]>(initialChapters)
  const [announcement, setAnnouncement] = React.useState("")
  const [draggingIndex, setDraggingIndex] = React.useState<number | null>(null)
  const [overIndex, setOverIndex] = React.useState<number | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const [saveError, setSaveError] = React.useState<string | null>(null)

  const itemRefs = React.useRef<Array<HTMLLIElement | null>>([])

  const hasChanged = React.useMemo(() => {
    if (items.length !== initialChapters.length) return true
    return items.some((item, idx) => item.id !== initialChapters[idx]?.id)
  }, [items, initialChapters])

  const reorderAndAnnounce = React.useCallback(
    (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= items.length ||
        toIndex >= items.length
      ) {
        return
      }
      const moved = items[fromIndex]
      if (!moved) return
      const next = moveItem(items, fromIndex, toIndex)
      setItems(next)
      setSaveError(null)
      setAnnouncement(
        t("studio.chapters.reorder.movedAnnouncement", {
          title: formatChapterDisplayTitle(moved),
          position: formatNumber(toIndex + 1),
          total: formatNumber(next.length),
        })
      )
    },
    [items]
  )

  const resolveDropIndex = (clientY: number): number | null => {
    for (let idx = 0; idx < items.length; idx += 1) {
      const node = itemRefs.current[idx]
      if (!node) continue
      const rect = node.getBoundingClientRect()
      if (clientY >= rect.top && clientY <= rect.bottom) {
        return idx
      }
    }
    if (items.length > 0) {
      const firstRect = itemRefs.current[0]?.getBoundingClientRect()
      if (firstRect && clientY < firstRect.top) return 0
      const lastRect = itemRefs.current[items.length - 1]?.getBoundingClientRect()
      if (lastRect && clientY > lastRect.bottom) return items.length - 1
    }
    return null
  }

  const handlePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (isSaving) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraggingIndex(index)
    setOverIndex(index)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingIndex === null || isSaving) return
    const targetIdx = resolveDropIndex(event.clientY)
    if (targetIdx !== null && targetIdx !== overIndex) {
      setOverIndex(targetIdx)
    }
  }

  const finishPointerDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingIndex === null) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const from = draggingIndex
    const to = overIndex
    setDraggingIndex(null)
    setOverIndex(null)
    if (to !== null && from !== to) {
      reorderAndAnnounce(from, to)
    }
  }

  const handleDragKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (isSaving) return
    if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault()
      reorderAndAnnounce(index, index - 1)
    } else if (event.key === "ArrowDown" && index < items.length - 1) {
      event.preventDefault()
      reorderAndAnnounce(index, index + 1)
    }
  }

  const handleSave = async () => {
    if (isSaving) return
    if (!hasChanged) {
      notify.info(t("studio.chapters.reorder.noChanges"))
      onCancel()
      return
    }
    setIsSaving(true)
    setSaveError(null)
    try {
      await reorderStudioChapters(
        novelId,
        items.map((chapter) => chapter.id)
      )
      notify.success(
        t("studio.chapters.reorder.saveSuccess", {
          count: formatNumber(items.length),
        })
      )
      onSaved()
    } catch (error) {
      const message =
        error instanceof StudioNovelsApiError
          ? error.message
          : t("common.states.errorTitle")
      setSaveError(message)
      notify.error(message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section
      aria-label={t("studio.chapters.reorder.bannerTitle")}
      className="space-y-4"
    >
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <Banner
        variant="info"
        title={t("studio.chapters.reorder.bannerTitle")}
        message={t("studio.chapters.reorder.bannerDesc")}
        className="rounded-lg border"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSaving}
              onClick={onCancel}
            >
              <XIcon aria-hidden="true" className="size-3.5" />
              <span>{t("studio.chapters.reorder.cancelButton")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving}
              onClick={() => void handleSave()}
            >
              {isSaving ? (
                <Spinner size="sm" />
              ) : (
                <SaveIcon aria-hidden="true" className="size-3.5" />
              )}
              <span>
                {isSaving
                  ? t("studio.chapters.reorder.savingButton")
                  : t("studio.chapters.reorder.saveButton")}
              </span>
            </Button>
          </div>
        }
      />

      {saveError ? (
        <InlineAlert
          variant="error"
          title={t("common.states.errorTitle")}
          description={saveError}
        />
      ) : null}

      <ol className="space-y-2">
        {items.map((chapter, index) => {
          const displayTitle = formatChapterDisplayTitle(chapter)
          const isDragging = draggingIndex === index
          const isDropTarget =
            draggingIndex !== null &&
            overIndex === index &&
            draggingIndex !== index

          return (
            <li
              key={chapter.id}
              ref={(node) => {
                itemRefs.current[index] = node
              }}
              data-reorder-index={index}
              className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5 transition-colors sm:flex-nowrap",
                isDragging && "border-primary bg-primary/5 opacity-80",
                isDropTarget && "border-primary ring-2 ring-primary/40",
                !isDragging && !isDropTarget && "border-border"
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  aria-label={t("studio.chapters.reorder.dragHandleLabel", {
                    title: displayTitle,
                  })}
                  onPointerDown={(event) => handlePointerDown(event, index)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishPointerDrag}
                  onPointerCancel={finishPointerDrag}
                  onKeyDown={(event) => handleDragKeyDown(event, index)}
                  className="inline-flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing disabled:opacity-50"
                >
                  <GripVerticalIcon aria-hidden="true" className="size-4" />
                </button>

                <span className="w-10 shrink-0 text-center text-xs font-semibold text-muted-foreground tabular-nums">
                  #{formatNumber(index + 1)}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {displayTitle}
                    </span>
                    {chapter.label ? (
                      <Badge variant="secondary" className="h-5 px-1.5 text-xs">
                        {chapter.label}
                      </Badge>
                    ) : null}
                    {chapter.volume !== null ? (
                      <Badge variant="outline" className="h-5 px-1.5 text-xs">
                        {t("studio.chapters.volumeBadge", {
                          volume: formatNumber(chapter.volume),
                        })}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <ChapterStateBadge state={chapter.state} />
                    <span className="tabular-nums">
                      {t("studio.chapters.charCount", {
                        count: formatNumber(chapter.charCount),
                      })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <IconButton
                  icon={<ArrowUpIcon className="size-4" />}
                  label={t("studio.chapters.reorder.moveUp", {
                    title: displayTitle,
                  })}
                  variant="outline"
                  size="icon-sm"
                  disabled={isSaving || index === 0}
                  onClick={() => reorderAndAnnounce(index, index - 1)}
                />
                <IconButton
                  icon={<ArrowDownIcon className="size-4" />}
                  label={t("studio.chapters.reorder.moveDown", {
                    title: displayTitle,
                  })}
                  variant="outline"
                  size="icon-sm"
                  disabled={isSaving || index === items.length - 1}
                  onClick={() => reorderAndAnnounce(index, index + 1)}
                />
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
