"use client"

import * as React from "react"
import { CheckIcon, DownloadIcon } from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import {
  deleteOfflineChapter,
  hasOfflineChapter,
  isOfflineStorageSupported,
  OfflineStorageError,
  saveOfflineChapter,
  type OfflineChapterTranslation,
} from "@/features/offline/offline-db"
import type { ChapterPayload } from "@/lib/contracts/catalog"

export interface SaveOfflineButtonProps {
  novel: ChapterPayload["novel"]
  chapter: {
    id: string
    number: number
    title: string
    label: string | null
    paragraphs: string[]
  }
  completedTranslation: OfflineChapterTranslation | null
}

async function verifyChapterIsPublicOnline(
  novelSlug: string,
  chapterNumber: number,
  expectedChapterId: string
): Promise<"public" | "not_public" | "network_error"> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "network_error"
  }
  try {
    const response = await fetch(
      `/api/v1/novels/${encodeURIComponent(novelSlug)}/chapters/${chapterNumber}`,
      {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
      }
    )
    if (
      response.status === 403 ||
      response.status === 404 ||
      response.status === 410
    ) {
      return "not_public"
    }
    if (!response.ok) {
      return "network_error"
    }
    const payload = (await response.json()) as {
      novel?: { isMature?: boolean }
      chapter?: { id?: string }
    }
    if (payload.novel?.isMature === true) {
      return "not_public"
    }
    if (
      typeof payload.chapter?.id === "string" &&
      payload.chapter.id !== expectedChapterId
    ) {
      return "not_public"
    }
    return "public"
  } catch {
    return "network_error"
  }
}

export function SaveOfflineButton({
  novel,
  chapter,
  completedTranslation,
}: SaveOfflineButtonProps) {
  const [saved, setSaved] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    let active = true
    if (
      novel.isMature ||
      chapter.paragraphs.length === 0 ||
      !isOfflineStorageSupported()
    ) {
      return
    }
    void hasOfflineChapter(chapter.id)
      .then((exists) => {
        if (active) setSaved(exists)
      })
      .catch(() => {
        if (active) setSaved(false)
      })
    return () => {
      active = false
    }
  }, [chapter.id, chapter.paragraphs.length, novel.isMature])

  if (novel.isMature || chapter.paragraphs.length === 0) {
    return null
  }

  const handleToggle = async () => {
    if (busy) return
    if (!isOfflineStorageSupported()) {
      notify.error(t("offline.saveButton.unsupportedError"))
      return
    }

    setBusy(true)
    try {
      if (saved) {
        await deleteOfflineChapter(chapter.id)
        setSaved(false)
        notify.info(t("offline.saveButton.removedToast"))
        return
      }

      const publicCheck = await verifyChapterIsPublicOnline(
        novel.slug,
        chapter.number,
        chapter.id
      )
      if (publicCheck === "not_public") {
        notify.error(t("offline.saveButton.notPublicError"))
        return
      }

      const result = await saveOfflineChapter({
        chapterId: chapter.id,
        novelId: novel.id,
        novelSlug: novel.slug,
        novelTitle: novel.title,
        sourceLang: novel.sourceLang,
        chapterNumber: chapter.number,
        chapterLabel: chapter.label,
        chapterTitle: chapter.title,
        paragraphs: chapter.paragraphs,
        translation: completedTranslation,
      })

      setSaved(true)
      notify.success(t("offline.saveButton.savedToast"))
      if (result.evictedCount > 0) {
        notify.info(
          t("offline.saveButton.evictedToast", {
            count: formatNumber(result.evictedCount),
          })
        )
      }
    } catch (error) {
      if (error instanceof OfflineStorageError) {
        if (error.code === "QUOTA_EXCEEDED") {
          notify.error(t("offline.saveButton.quotaError"))
          return
        }
        notify.error(t("offline.saveButton.unsupportedError"))
        return
      }
      notify.error(t("offline.saveButton.unsupportedError"))
    } finally {
      setBusy(false)
    }
  }

  const label = busy
    ? t("offline.saveButton.saving")
    : saved
      ? t("offline.saveButton.remove")
      : t("offline.saveButton.save")

  return (
    <IconButton
      icon={
        saved ? (
          <CheckIcon className="size-4" />
        ) : (
          <DownloadIcon className="size-4" />
        )
      }
      label={label}
      size="icon"
      variant={saved ? "secondary" : "ghost"}
      tooltipSide="bottom"
      aria-pressed={saved}
      disabled={busy}
      className="min-h-9 min-w-9 text-current hover:bg-current/10"
      onClick={() => void handleToggle()}
    />
  )
}
