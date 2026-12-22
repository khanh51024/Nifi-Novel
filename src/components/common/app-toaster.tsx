"use client"

import * as React from "react"
import dynamic from "next/dynamic"

import { subscribeToasterWake } from "@/components/common/notify"

const LazyAppToasterImpl = dynamic(
  () =>
    import("@/components/layout/app-toaster-impl").then(
      (mod) => mod.AppToasterImpl
    ),
  { ssr: false }
)

const IDLE_MOUNT_DELAY_MS = 1500

export function AppToaster() {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    let active = true
    const activate = () => {
      if (!active) return
      setMounted(true)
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

  if (!mounted) {
    return null
  }

  return <LazyAppToasterImpl />
}
