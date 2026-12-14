"use client"

import * as React from "react"

export function useWakeLock(active: boolean): void {
  React.useEffect(() => {
    if (
      !active ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator)
    ) {
      return
    }

    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = async () => {
      try {
        if (document.visibilityState !== "visible") return
        const nextSentinel = await navigator.wakeLock.request("screen")
        if (cancelled) {
          await nextSentinel.release().catch(() => {})
          return
        }
        sentinel = nextSentinel
      } catch {
        // Best-effort API; browsers may reject based on battery/focus policies.
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquire()
      }
    }

    void acquire()
    document.addEventListener("visibilitychange", handleVisibility)

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", handleVisibility)
      if (sentinel) {
        void sentinel.release().catch(() => {})
        sentinel = null
      }
    }
  }, [active])
}
