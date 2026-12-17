"use client"

import * as React from "react"

import { Banner } from "@/components/common/banner"
import { t } from "@/components/i18n/t"
import { fetchAnnouncements } from "@/features/notifications/notifications-api"
import {
  announcementSchema,
  type Announcement,
} from "@/lib/contracts/notifications"
import { z } from "zod"

const DISMISSED_STORAGE_KEY = "nifinovel:dismissed-announcements"
const ANNOUNCEMENTS_CACHE_KEY = "nifinovel:announcements-cache"
const ANNOUNCEMENTS_TTL_MS = 60_000
const SERVER_EMPTY: Announcement[] = []
const EMPTY_DISMISSED = new Set<string>()

const storedCacheSchema = z.object({
  fetchedAt: z.number().finite(),
  items: z.array(announcementSchema),
})

let rawAnnouncements: Announcement[] | null = null
let dismissedIds: Set<string> | null = null
let fetchedAt = 0
let visibleSnapshot: Announcement[] = SERVER_EMPTY
let cachedFallbackInput: Announcement[] | null = null
let cachedFallbackDismissed: Set<string> | null = null
let cachedFallbackResult: Announcement[] = SERVER_EMPTY
let inFlightAnnouncements: Promise<void> | null = null
let inFlightController: AbortController | null = null
let unloadListenerBound = false

const listeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) {
    listener()
  }
}

function recomputeSnapshot() {
  if (!rawAnnouncements || rawAnnouncements.length === 0) {
    visibleSnapshot = SERVER_EMPTY
    return
  }
  const dismissed = dismissedIds ?? new Set<string>()
  const next = rawAnnouncements.filter((item) => !dismissed.has(item.id))
  visibleSnapshot = next.length === 0 ? SERVER_EMPTY : next
}

function readDismissedFromStorage(): Set<string> {
  if (typeof window === "undefined") return new Set()
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter((item): item is string => typeof item === "string")
    )
  } catch {
    return new Set()
  }
}

function writeDismissedToStorage(ids: Set<string>) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify([...ids].slice(-100))
    )
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function readCacheFromStorage(): { fetchedAt: number; items: Announcement[] } | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(ANNOUNCEMENTS_CACHE_KEY)
    if (!raw) return null
    const parsed = storedCacheSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return null
    if (Date.now() - parsed.data.fetchedAt >= ANNOUNCEMENTS_TTL_MS) {
      return null
    }
    return parsed.data
  } catch {
    return null
  }
}

function writeCacheToStorage(items: Announcement[], timestamp: number) {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(
      ANNOUNCEMENTS_CACHE_KEY,
      JSON.stringify({ fetchedAt: timestamp, items })
    )
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function ensureClientHydrated() {
  if (typeof window === "undefined") return
  let changed = false
  if (dismissedIds === null) {
    dismissedIds = readDismissedFromStorage()
    changed = true
  }
  if (rawAnnouncements === null) {
    const cached = readCacheFromStorage()
    if (cached) {
      rawAnnouncements = cached.items
      fetchedAt = cached.fetchedAt
      changed = true
    }
  }
  if (changed) {
    recomputeSnapshot()
  }
}

function bindAnnouncementUnloadAbort() {
  if (unloadListenerBound || typeof window === "undefined") return
  unloadListenerBound = true
  const abortActive = () => {
    inFlightController?.abort()
  }
  window.addEventListener("pagehide", abortActive)
  window.addEventListener("beforeunload", abortActive)
}

async function refreshAnnouncements() {
  ensureClientHydrated()
  const now = Date.now()
  if (rawAnnouncements !== null && now - fetchedAt < ANNOUNCEMENTS_TTL_MS) {
    return
  }
  if (inFlightAnnouncements) {
    return inFlightAnnouncements
  }

  bindAnnouncementUnloadAbort()
  const controller = new AbortController()
  inFlightController = controller

  inFlightAnnouncements = (async () => {
    try {
      const data = await fetchAnnouncements(controller.signal)
      if (controller.signal.aborted) return
      const timestamp = Date.now()
      rawAnnouncements = data
      fetchedAt = timestamp
      writeCacheToStorage(data, timestamp)
      recomputeSnapshot()
      emitChange()
    } catch {
      if (!controller.signal.aborted) {
        fetchedAt = Date.now()
      }
    } finally {
      if (inFlightController === controller) {
        inFlightController = null
      }
      inFlightAnnouncements = null
    }
  })()

  return inFlightAnnouncements
}

function dismissAnnouncement(id: string) {
  ensureClientHydrated()
  const next = new Set(dismissedIds ?? [])
  next.add(id)
  dismissedIds = next
  writeDismissedToStorage(next)
  recomputeSnapshot()
  emitChange()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getFilteredFallback(initial: Announcement[]): Announcement[] {
  if (initial.length === 0) return SERVER_EMPTY
  const dismissed = dismissedIds ?? EMPTY_DISMISSED
  if (
    cachedFallbackInput === initial &&
    cachedFallbackDismissed === dismissed
  ) {
    return cachedFallbackResult
  }
  cachedFallbackInput = initial
  cachedFallbackDismissed = dismissed
  const next = initial.filter((item) => !dismissed.has(item.id))
  cachedFallbackResult = next.length === 0 ? SERVER_EMPTY : next
  return cachedFallbackResult
}

export interface AnnouncementBannerBarProps {
  initialAnnouncements?: Announcement[]
}

export function AnnouncementBannerBar({
  initialAnnouncements = SERVER_EMPTY,
}: AnnouncementBannerBarProps) {
  const getClientSnapshot = React.useCallback(() => {
    ensureClientHydrated()
    if (rawAnnouncements !== null) {
      return visibleSnapshot
    }
    return getFilteredFallback(initialAnnouncements)
  }, [initialAnnouncements])

  const getServerSnapshot = React.useCallback(
    () => initialAnnouncements,
    [initialAnnouncements]
  )

  const visibleAnnouncements = React.useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot
  )

  React.useEffect(() => {
    void refreshAnnouncements()

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshAnnouncements()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [])

  if (visibleAnnouncements.length === 0) return null

  return (
    <div
      role="region"
      aria-label={t("announcements.regionAria")}
      className="w-full"
    >
      {visibleAnnouncements.map((item) => {
        const hasBody = Boolean(item.body && item.body.trim().length > 0)
        return (
          <Banner
            key={item.id}
            variant={item.level}
            title={hasBody ? item.title : undefined}
            message={hasBody ? item.body : item.title}
            dismissible
            onDismiss={() => dismissAnnouncement(item.id)}
          />
        )
      })}
    </div>
  )
}
