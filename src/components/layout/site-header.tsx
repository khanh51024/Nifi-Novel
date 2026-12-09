import { Suspense } from "react"

import {
  HeaderAuthDesktopFallback,
  HeaderAuthDesktopSlot,
  HeaderAuthMobileFallback,
  HeaderAuthMobileSlot,
} from "@/components/layout/header-auth-slot"
import { SiteHeaderShell } from "@/components/layout/site-header-shell"

export function SiteHeader() {
  return (
    <SiteHeaderShell
      desktopAuth={
        <Suspense fallback={<HeaderAuthDesktopFallback />}>
          <HeaderAuthDesktopSlot />
        </Suspense>
      }
      mobileAuth={
        <Suspense fallback={<HeaderAuthMobileFallback />}>
          <HeaderAuthMobileSlot />
        </Suspense>
      }
    />
  )
}
