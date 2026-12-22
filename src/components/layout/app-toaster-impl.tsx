"use client"

import * as React from "react"
import { toast } from "sonner"

import { registerMountedToaster } from "@/components/common/notify"
import { Toaster } from "@/components/ui/sonner"

export function AppToasterImpl() {
  const [isMobile, setIsMobile] = React.useState(false)

  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)")
    const update = () => setIsMobile(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])

  React.useEffect(() => {
    return registerMountedToaster(toast)
  }, [])

  return (
    <Toaster
      position={isMobile ? "bottom-center" : "bottom-right"}
      visibleToasts={3}
      closeButton
      richColors={false}
      offset={{ bottom: 16, right: 16, left: 16 }}
    />
  )
}
