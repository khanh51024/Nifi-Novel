"use client"

import * as React from "react"

import { t } from "@/components/i18n/t"
import { flushOfflineProgressQueue } from "@/features/offline/progress-queue"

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

function getServerOnlineSnapshot(): boolean {
  return true
}

type OfflineBannerComponent = React.ComponentType

let bannerLoader: Promise<OfflineBannerComponent> | null = null

function loadOfflineBanner(): Promise<OfflineBannerComponent> {
  if (!bannerLoader) {
    bannerLoader = import("@/features/offline/offline-banner")
      .then((mod) => mod.OfflineBanner)
      .catch((error) => {
        bannerLoader = null
        throw error
      })
  }
  return bannerLoader
}

export function OfflineBootstrap() {
  const isOnline = React.useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  )
  const [Banner, setBanner] = React.useState<OfflineBannerComponent | null>(null)

  // Register Service Worker, preload offline banner chunk, and flush queued progress after idle.
  React.useEffect(() => {
    let active = true
    let idleCallbackId: number | null = null
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null

    const runIdleTasks = () => {
      if (!active) return

      if (
        process.env.NODE_ENV === "production" &&
        typeof navigator !== "undefined" &&
        "serviceWorker" in navigator
      ) {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/", updateViaCache: "none" })
          .catch(() => {
            // Silent per P7-04 requirement: registration errors must not disrupt the app.
          })
      }

      void loadOfflineBanner()
        .then((Comp) => {
          if (active) setBanner(() => Comp)
        })
        .catch(() => {
          // Fallback status bar renders if the user goes offline before preload completes.
        })

      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        void flushOfflineProgressQueue()
      }
    }

    const scheduleIdle = () => {
      if (!active) return
      if (typeof window.requestIdleCallback === "function") {
        idleCallbackId = window.requestIdleCallback(runIdleTasks, {
          timeout: 2000,
        })
      } else {
        fallbackTimer = setTimeout(runIdleTasks, 1000)
      }
    }

    if (document.readyState === "complete") {
      scheduleIdle()
    } else {
      window.addEventListener("load", scheduleIdle, { once: true })
    }

    const handleOnline = () => {
      void flushOfflineProgressQueue()
    }
    window.addEventListener("online", handleOnline)

    return () => {
      active = false
      window.removeEventListener("load", scheduleIdle)
      window.removeEventListener("online", handleOnline)
      if (fallbackTimer !== null) clearTimeout(fallbackTimer)
      if (
        idleCallbackId !== null &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleCallbackId)
      }
    }
  }, [])

  if (isOnline) {
    return null
  }

  if (Banner) {
    return <Banner />
  }

  // Minimal zero-chunk fallback if connectivity dropped before the idle preload ran.
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-50 mx-auto max-w-2xl px-3">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-4 py-2.5 text-sm text-warning-text shadow-lg"
      >
        <p className="min-w-0 flex-1 font-medium leading-5">
          {t("offline.banner.message")}
        </p>
        <a
          href="/ngoai-tuyen"
          className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-warning-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("offline.banner.openLibrary")}
        </a>
      </div>
    </div>
  )
}
