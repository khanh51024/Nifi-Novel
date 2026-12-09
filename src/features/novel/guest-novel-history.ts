"use client"

import * as React from "react"

import {
  GUEST_HISTORY_KEY,
  guestHistory,
  type GuestHistoryItem,
} from "@/lib/history/guest-history"

const EMPTY_HISTORY: GuestHistoryItem[] = []

let cachedRaw: string | null | undefined
let cachedItems: GuestHistoryItem[] = EMPTY_HISTORY

function getClientSnapshot(): GuestHistoryItem[] {
  if (typeof window === "undefined") return EMPTY_HISTORY
  try {
    const raw = window.localStorage.getItem(GUEST_HISTORY_KEY)
    if (raw === cachedRaw) return cachedItems
    cachedRaw = raw
    cachedItems = raw ? guestHistory.read() : EMPTY_HISTORY
    return cachedItems
  } catch {
    return EMPTY_HISTORY
  }
}

function getServerSnapshot(): GuestHistoryItem[] {
  return EMPTY_HISTORY
}

function subscribeGuestHistory(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === GUEST_HISTORY_KEY) {
      cachedRaw = undefined
      onStoreChange()
    }
  }

  window.addEventListener("storage", handleStorage)
  return () => window.removeEventListener("storage", handleStorage)
}

export function useGuestNovelChapter(
  novelId: string,
  enabled: boolean
): number | null {
  const items = React.useSyncExternalStore(
    subscribeGuestHistory,
    getClientSnapshot,
    getServerSnapshot
  )
  if (!enabled) return null
  return items.find((item) => item.novelId === novelId)?.chapter.number ?? null
}
