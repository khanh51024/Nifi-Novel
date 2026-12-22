"use client"

import * as React from "react"

import { GuestHistorySyncOnce } from "@/features/library/guest-history-sync-once"
import {
  flushOfflineProgressQueue,
  reconcileOfflineProgressUser,
} from "@/features/offline/progress-queue"
import { useReaderSessionStore } from "@/features/reader/reader-session-store"
import { useReaderSettingsStore } from "@/features/reader/reader-settings-store"
import type { Bookmark, ReaderSettings } from "@/lib/contracts/library"

export interface ReaderPersonalBridgeProps {
  chapterKey: string
  isAuthenticated: boolean
  userId: string | null
  canRetranslate: boolean
  serverSettings: ReaderSettings | null
  bookmarks: Bookmark[]
  serverParagraphIndex: number | null
}

export function ReaderPersonalBridge({
  chapterKey,
  isAuthenticated,
  userId,
  canRetranslate,
  serverSettings,
  bookmarks,
  serverParagraphIndex,
}: ReaderPersonalBridgeProps) {
  const setSession = useReaderSessionStore((state) => state.setSession)
  const syncFromServerOnce = useReaderSettingsStore(
    (state) => state.syncFromServerOnce
  )

  React.useEffect(() => {
    setSession(chapterKey, {
      isAuthenticated,
      userId,
      canRetranslate,
      bookmarks,
      serverParagraphIndex,
    })

    reconcileOfflineProgressUser(isAuthenticated ? userId : null)

    if (isAuthenticated && userId) {
      void flushOfflineProgressQueue({ expectedUserId: userId })
    }

    if (isAuthenticated && userId && serverSettings) {
      useReaderSettingsStore.persist.rehydrate()
      syncFromServerOnce(userId, serverSettings)
    }
  }, [
    chapterKey,
    isAuthenticated,
    userId,
    canRetranslate,
    serverSettings,
    bookmarks,
    serverParagraphIndex,
    setSession,
    syncFromServerOnce,
  ])

  return isAuthenticated && userId ? (
    <GuestHistorySyncOnce userId={userId} />
  ) : null
}
