"use client"

import { guestHistory } from "@/lib/history/guest-history"

const SYNC_TIMEOUT_MS = 2000
const SYNC_SESSION_PREFIX = "nifinovel:guest-history-sync:"

export function clearGuestHistorySyncSessionFlag(userId?: string): void {
  if (typeof window === "undefined") return
  try {
    if (userId) {
      window.sessionStorage.removeItem(`${SYNC_SESSION_PREFIX}${userId}`)
      return
    }
    const keys: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i)
      if (key?.startsWith(SYNC_SESSION_PREFIX)) {
        keys.push(key)
      }
    }
    for (const key of keys) {
      window.sessionStorage.removeItem(key)
    }
  } catch {
    // sessionStorage may be unavailable in restricted contexts.
  }
}

export async function syncGuestHistory(): Promise<boolean> {
  const payload = guestHistory.toSyncPayload()
  if (payload.items.length === 0) return true

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)

  try {
    const response = await fetch("/api/v1/me/history/sync", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (response.ok) {
      guestHistory.clear()
      return true
    }
    return false
  } catch {
    // Keep guest-history in localStorage so a later session can retry.
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

export async function syncGuestHistoryOncePerSession(
  userId: string
): Promise<void> {
  if (typeof window === "undefined") return
  const payload = guestHistory.toSyncPayload()
  if (payload.items.length === 0) return

  const sessionKey = `${SYNC_SESSION_PREFIX}${userId}`
  try {
    if (window.sessionStorage.getItem(sessionKey) === "1") {
      return
    }
    window.sessionStorage.setItem(sessionKey, "1")
  } catch {
    // Proceed best-effort even if sessionStorage is unavailable.
  }

  await syncGuestHistory()
}
