"use client"

import { create } from "zustand"

import {
  fetchUnreadCountLight,
  NotificationsLightApiError,
} from "@/features/notifications/notifications-light-api"

export const UNREAD_COUNT_STALE_MS = 45_000

const UNREAD_CACHE_KEY = "nifinovel:unread-count-cache"

let inFlightRefresh: Promise<void> | null = null
let inFlightController: AbortController | null = null
let unloadListenerBound = false

export function abortUnreadCountRefresh() {
  inFlightController?.abort()
  inFlightController = null
  inFlightRefresh = null
}

function bindUnloadAbort() {
  if (unloadListenerBound || typeof window === "undefined") return
  unloadListenerBound = true
  const abortActive = () => {
    abortUnreadCountRefresh()
  }
  window.addEventListener("pagehide", abortActive)
  window.addEventListener("beforeunload", abortActive)
}

function readCachedUnread(): { count: number; fetchedAt: number } | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(UNREAD_CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return null
    const record = parsed as Record<string, unknown>
    if (
      typeof record.count === "number" &&
      Number.isInteger(record.count) &&
      record.count >= 0 &&
      typeof record.fetchedAt === "number" &&
      Number.isFinite(record.fetchedAt)
    ) {
      return { count: record.count, fetchedAt: record.fetchedAt }
    }
    return null
  } catch {
    return null
  }
}

function writeCachedUnread(count: number, fetchedAt: number) {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(
      UNREAD_CACHE_KEY,
      JSON.stringify({ count, fetchedAt })
    )
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function clearCachedUnread() {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(UNREAD_CACHE_KEY)
  } catch {
    // Ignore storage errors.
  }
}

interface UnreadCountState {
  count: number | null
  fetchedAt: number | null
  isLoading: boolean
  refresh: (options?: { force?: boolean }) => Promise<void>
  setCount: (count: number) => void
  decrement: (by?: number) => void
  reset: () => void
}

export const useUnreadCountStore = create<UnreadCountState>((set, get) => ({
  count: null,
  fetchedAt: null,
  isLoading: false,

  refresh: async (options) => {
    const force = options?.force ?? false
    const { fetchedAt } = get()
    const now = Date.now()

    if (!force && fetchedAt !== null && now - fetchedAt < UNREAD_COUNT_STALE_MS) {
      return
    }

    if (!force && fetchedAt === null) {
      const cached = readCachedUnread()
      if (cached && now - cached.fetchedAt < UNREAD_COUNT_STALE_MS) {
        set({
          count: cached.count,
          fetchedAt: cached.fetchedAt,
          isLoading: false,
        })
        return
      }
    }

    if (inFlightRefresh) {
      return inFlightRefresh
    }

    bindUnloadAbort()
    const controller = new AbortController()
    inFlightController = controller
    set({ isLoading: true })

    inFlightRefresh = (async () => {
      try {
        const result = await fetchUnreadCountLight(controller.signal)
        if (controller.signal.aborted) return
        const timestamp = Date.now()
        writeCachedUnread(result.count, timestamp)
        set({
          count: result.count,
          fetchedAt: timestamp,
          isLoading: false,
        })
      } catch (error) {
        if (controller.signal.aborted) {
          set({ isLoading: false })
          return
        }
        if (
          error instanceof NotificationsLightApiError &&
          error.status === 401
        ) {
          const timestamp = Date.now()
          clearCachedUnread()
          set({
            count: 0,
            fetchedAt: timestamp,
            isLoading: false,
          })
          return
        }
        // Keep last known count and back off until staleTime expires so 429/network
        // errors never spam the endpoint or emit console errors.
        set({
          fetchedAt: Date.now(),
          isLoading: false,
        })
      } finally {
        if (inFlightController === controller) {
          inFlightController = null
          inFlightRefresh = null
        }
      }
    })()

    return inFlightRefresh
  },

  setCount: (count) => {
    const normalized = Math.max(0, count)
    const timestamp = Date.now()
    writeCachedUnread(normalized, timestamp)
    set({
      count: normalized,
      fetchedAt: timestamp,
    })
  },

  decrement: (by = 1) => {
    set((state) => {
      const next =
        state.count === null ? null : Math.max(0, state.count - Math.max(0, by))
      if (next !== null) {
        writeCachedUnread(next, state.fetchedAt ?? Date.now())
      }
      return { count: next }
    })
  },

  reset: () => {
    abortUnreadCountRefresh()
    clearCachedUnread()
    set({
      count: null,
      fetchedAt: null,
      isLoading: false,
    })
  },
}))
