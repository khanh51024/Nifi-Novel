"use client"

import "@/components/i18n/register-offline"
import * as React from "react"

import { ErrorState } from "@/components/common/error-state"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import {
  clearAllOfflineChapters,
  deleteOfflineChapter,
  isOfflineChapterExpired,
  isOfflineStorageSupported,
  listOfflineChapters,
  touchOfflineChapterOpened,
  verifyOfflineChaptersOnline,
  type OfflineChapterRecord,
} from "@/features/offline/offline-db"
import { OfflineLibraryView } from "@/features/offline/offline-library-view"
import { OfflineReaderView } from "@/features/offline/offline-reader-view"

function subscribeOnlineStatus(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {}
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

function getOnlineSnapshot(): boolean {
  if (typeof navigator === "undefined") return true
  return navigator.onLine !== false
}

function readChapterParamFromLocation(): string | null {
  if (typeof window === "undefined") return null
  const value = new URLSearchParams(window.location.search).get("c")
  return value && value.trim().length > 0 ? value.trim() : null
}

function updateChapterParamInHistory(chapterId: string | null): void {
  if (typeof window === "undefined") return
  const nextUrl = chapterId
    ? `/ngoai-tuyen?c=${encodeURIComponent(chapterId)}`
    : "/ngoai-tuyen"
  const current = window.location.pathname + window.location.search
  if (current === nextUrl) return
  try {
    window.history.pushState(null, "", nextUrl)
  } catch {
    // Ignore history API restrictions.
  }
}

export function OfflineWorkspace() {
  const isOnline = React.useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    () => true
  )

  const [status, setStatus] = React.useState<"loading" | "ready" | "error">(
    "loading"
  )
  const [chapters, setChapters] = React.useState<OfflineChapterRecord[]>([])
  const [activeChapterId, setActiveChapterId] = React.useState<string | null>(
    null
  )
  const [verifying, setVerifying] = React.useState(false)
  const [deletingAll, setDeletingAll] = React.useState(false)

  const verifyingRef = React.useRef(false)
  const autoVerifiedOnceRef = React.useRef(false)

  const runVerification = React.useCallback(
    async (
      targetChapters: readonly OfflineChapterRecord[],
      announceClean: boolean
    ) => {
      if (verifyingRef.current || targetChapters.length === 0) return
      if (typeof navigator !== "undefined" && navigator.onLine === false) return

      verifyingRef.current = true
      setVerifying(true)
      try {
        const result = await verifyOfflineChaptersOnline(targetChapters)
        const refreshed = await listOfflineChapters()
        setChapters(refreshed)

        if (result.removedIds.length > 0) {
          const removedSet = new Set(result.removedIds)
          setActiveChapterId((prev) => {
            if (prev && removedSet.has(prev)) {
              updateChapterParamInHistory(null)
              return null
            }
            return prev
          })
          notify.info(
            t("offline.page.removedOnlineNotice", {
              count: formatNumber(result.removedIds.length),
            })
          )
        } else if (
          announceClean &&
          (result.failedCount > 0 || result.deferredCount > 0)
        ) {
          notify.info(t("offline.page.verifyPartialToast"))
        } else if (announceClean) {
          notify.success(t("offline.page.verifyDoneToast"))
        }
      } catch {
        // Keep current offline records untouched on verification errors.
      } finally {
        verifyingRef.current = false
        setVerifying(false)
      }
    },
    []
  )

  const [reloadNonce, setReloadNonce] = React.useState(0)

  const handleRetryLoad = React.useCallback(() => {
    setStatus("loading")
    setReloadNonce((prev) => prev + 1)
  }, [])

  React.useEffect(() => {
    let cancelled = false

    const load = async () => {
      if (!isOfflineStorageSupported()) {
        if (!cancelled) setStatus("error")
        return
      }
      try {
        const items = await listOfflineChapters()
        if (cancelled) return
        setChapters(items)
        setStatus("ready")

        const requestedId = readChapterParamFromLocation()
        if (requestedId) {
          const match = items.find((item) => item.chapterId === requestedId)
          if (match && !isOfflineChapterExpired(match)) {
            setActiveChapterId(match.chapterId)
            void touchOfflineChapterOpened(match.chapterId)
          } else {
            setActiveChapterId(null)
            updateChapterParamInHistory(null)
          }
        }

        if (
          !autoVerifiedOnceRef.current &&
          items.length > 0 &&
          (typeof navigator === "undefined" || navigator.onLine !== false)
        ) {
          autoVerifiedOnceRef.current = true
          void runVerification(items, false)
        }
      } catch {
        if (!cancelled) setStatus("error")
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [reloadNonce, runVerification])

  // Keep state aligned with browser Back/Forward without triggering network navigations.
  React.useEffect(() => {
    const onPopState = () => {
      const requestedId = readChapterParamFromLocation()
      if (!requestedId) {
        setActiveChapterId(null)
        return
      }
      const match = chapters.find((item) => item.chapterId === requestedId)
      if (match && !isOfflineChapterExpired(match)) {
        setActiveChapterId(match.chapterId)
      } else {
        setActiveChapterId(null)
      }
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [chapters])

  // Re-verify automatically when connectivity returns.
  React.useEffect(() => {
    const onOnline = () => {
      if (chapters.length > 0) {
        void runVerification(chapters, false)
      }
    }
    window.addEventListener("online", onOnline)
    return () => window.removeEventListener("online", onOnline)
  }, [chapters, runVerification])

  const handleOpenChapter = React.useCallback(
    (chapter: OfflineChapterRecord) => {
      if (isOfflineChapterExpired(chapter)) return
      setActiveChapterId(chapter.chapterId)
      updateChapterParamInHistory(chapter.chapterId)
      void touchOfflineChapterOpened(chapter.chapterId).then((updated) => {
        if (!updated) return
        setChapters((prev) =>
          prev
            .map((item) =>
              item.chapterId === updated.chapterId ? updated : item
            )
            .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
        )
      })
    },
    []
  )

  const handleBackToList = React.useCallback(() => {
    setActiveChapterId(null)
    updateChapterParamInHistory(null)
  }, [])

  const handleDeleteChapter = React.useCallback(
    async (chapter: OfflineChapterRecord) => {
      try {
        await deleteOfflineChapter(chapter.chapterId)
        setChapters((prev) =>
          prev.filter((item) => item.chapterId !== chapter.chapterId)
        )
        if (activeChapterId === chapter.chapterId) {
          setActiveChapterId(null)
          updateChapterParamInHistory(null)
        }
        notify.info(t("offline.saveButton.removedToast"))
      } catch {
        notify.error(t("offline.page.storageErrorTitle"))
      }
    },
    [activeChapterId]
  )

  const handleDeleteAll = React.useCallback(async () => {
    setDeletingAll(true)
    try {
      await clearAllOfflineChapters()
      setChapters([])
      setActiveChapterId(null)
      updateChapterParamInHistory(null)
      notify.info(t("offline.page.deleteAllSuccessToast"))
    } catch {
      notify.error(t("offline.page.storageErrorTitle"))
    } finally {
      setDeletingAll(false)
    }
  }, [])

  if (status === "loading") {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
        <LoadingState isLoading />
      </div>
    )
  }

  if (status === "error") {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
        <ErrorState
          title={t("offline.page.storageErrorTitle")}
          message={t("offline.page.storageErrorDesc")}
          onRetry={handleRetryLoad}
        />
      </div>
    )
  }

  const activeChapter = activeChapterId
    ? chapters.find((item) => item.chapterId === activeChapterId) ?? null
    : null

  if (activeChapter && !isOfflineChapterExpired(activeChapter)) {
    return (
      <OfflineReaderView chapter={activeChapter} onBack={handleBackToList} />
    )
  }

  return (
    <OfflineLibraryView
      chapters={chapters}
      isOnline={isOnline}
      verifying={verifying}
      deletingAll={deletingAll}
      onOpenChapter={handleOpenChapter}
      onDeleteChapter={(ch) => void handleDeleteChapter(ch)}
      onDeleteAll={() => void handleDeleteAll()}
      onVerifyOnline={() => void runVerification(chapters, true)}
    />
  )
}
