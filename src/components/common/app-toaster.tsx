"use client"

import * as React from "react"

import { subscribeToasterWake } from "@/components/common/notify"

const IDLE_MOUNT_DELAY_MS = 1500

export function AppToaster() {
  const [Toaster, setToaster] = React.useState<React.ComponentType | null>(null)

  React.useEffect(() => {
    let active = true
    let loading = false
    // Không dùng next/dynamic: chunk tải hỏng sẽ ném lỗi ở root layout và thay cả trang
    // bằng global-error. Ở đây lần notify kế tiếp sẽ tự thử lại.
    const activate = () => {
      if (!active || loading) return
      loading = true
      import("@/components/layout/app-toaster-impl")
        .then((mod) => {
          if (active) setToaster(() => mod.AppToasterImpl)
        })
        .catch(() => {
          loading = false
        })
    }

    const unsubscribe = subscribeToasterWake(activate)

    let idleTimer: ReturnType<typeof setTimeout> | null = null
    let idleCallbackId: number | null = null

    const scheduleIdleMount = () => {
      if (!active) return
      idleTimer = setTimeout(() => {
        if (!active) return
        if (typeof window.requestIdleCallback === "function") {
          idleCallbackId = window.requestIdleCallback(() => activate(), {
            timeout: 1000,
          })
        } else {
          activate()
        }
      }, IDLE_MOUNT_DELAY_MS)
    }

    const onLoad = () => scheduleIdleMount()
    if (document.readyState === "complete") {
      scheduleIdleMount()
    } else {
      window.addEventListener("load", onLoad, { once: true })
    }

    return () => {
      active = false
      unsubscribe()
      window.removeEventListener("load", onLoad)
      if (idleTimer !== null) clearTimeout(idleTimer)
      if (
        idleCallbackId !== null &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleCallbackId)
      }
    }
  }, [])

  return Toaster ? <Toaster /> : null
}
