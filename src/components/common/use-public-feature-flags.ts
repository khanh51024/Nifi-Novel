"use client"

import * as React from "react"

import { parsePublicFeatureFlags } from "@/components/common/client-validators"
import type { PublicFeatureFlags } from "@/lib/contracts/config"

export const PUBLIC_FEATURE_FLAGS_STALE_MS = 60_000

const SNAPSHOTS = {
  "00": Object.freeze<PublicFeatureFlags>({ maintenance: false, giphy: false }),
  "01": Object.freeze<PublicFeatureFlags>({ maintenance: false, giphy: true }),
  "10": Object.freeze<PublicFeatureFlags>({ maintenance: true, giphy: false }),
  "11": Object.freeze<PublicFeatureFlags>({ maintenance: true, giphy: true }),
} as const

export const DEFAULT_PUBLIC_FEATURE_FLAGS: PublicFeatureFlags = SNAPSHOTS["01"]

function canonicalizeFlags(flags: PublicFeatureFlags): PublicFeatureFlags {
  if (flags.maintenance) {
    return flags.giphy ? SNAPSHOTS["11"] : SNAPSHOTS["10"]
  }
  return flags.giphy ? SNAPSHOTS["01"] : SNAPSHOTS["00"]
}

let clientFlags: PublicFeatureFlags | null = null
let fetchedAt = 0
let inFlightRefresh: Promise<void> | null = null
let inFlightController: AbortController | null = null
let windowListenersBound = false

const listeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) {
    listener()
  }
}

export function abortPublicFeatureFlagsRefresh() {
  inFlightController?.abort()
  inFlightController = null
  inFlightRefresh = null
}

async function refreshPublicFeatureFlags(): Promise<void> {
  if (typeof window === "undefined") return

  const now = Date.now()
  if (fetchedAt !== 0 && now - fetchedAt < PUBLIC_FEATURE_FLAGS_STALE_MS) {
    return
  }

  if (inFlightRefresh) {
    return inFlightRefresh
  }

  const controller = new AbortController()
  inFlightController = controller

  inFlightRefresh = (async () => {
    try {
      const response = await fetch("/api/v1/config/public", {
        method: "GET",
        credentials: "same-origin",
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!response.ok) {
        fetchedAt = Date.now()
        return
      }
      const raw: unknown = await response.json()
      if (controller.signal.aborted) return
      const parsed = parsePublicFeatureFlags(raw)
      if (!parsed) {
        fetchedAt = Date.now()
        return
      }
      const next = canonicalizeFlags(parsed)
      fetchedAt = Date.now()
      if (clientFlags !== next) {
        clientFlags = next
        emitChange()
      }
    } catch {
      if (controller.signal.aborted) return
      // Keep last known flags and back off until staleTime expires.
      fetchedAt = Date.now()
    } finally {
      if (inFlightController === controller) {
        inFlightController = null
        inFlightRefresh = null
      }
    }
  })()

  return inFlightRefresh
}

function handleWindowFocus() {
  void refreshPublicFeatureFlags()
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    void refreshPublicFeatureFlags()
  }
}

function handlePageUnload() {
  abortPublicFeatureFlagsRefresh()
}

function bindWindowListeners() {
  if (windowListenersBound || typeof window === "undefined") return
  windowListenersBound = true
  window.addEventListener("focus", handleWindowFocus)
  document.addEventListener("visibilitychange", handleVisibilityChange)
  window.addEventListener("pagehide", handlePageUnload)
  window.addEventListener("beforeunload", handlePageUnload)
}

function unbindWindowListeners() {
  if (!windowListenersBound || typeof window === "undefined") return
  windowListenersBound = false
  window.removeEventListener("focus", handleWindowFocus)
  document.removeEventListener("visibilitychange", handleVisibilityChange)
  window.removeEventListener("pagehide", handlePageUnload)
  window.removeEventListener("beforeunload", handlePageUnload)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  bindWindowListeners()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      unbindWindowListeners()
      abortPublicFeatureFlagsRefresh()
    }
  }
}

export function usePublicFeatureFlags(
  initialFlags?: PublicFeatureFlags
): PublicFeatureFlags {
  const fallback = initialFlags
    ? canonicalizeFlags(initialFlags)
    : DEFAULT_PUBLIC_FEATURE_FLAGS

  const getClientSnapshot = React.useCallback(
    () => clientFlags ?? fallback,
    [fallback]
  )

  const getServerSnapshot = React.useCallback(() => fallback, [fallback])

  const flags = React.useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot
  )

  React.useEffect(() => {
    void refreshPublicFeatureFlags()
  }, [])

  return flags
}
