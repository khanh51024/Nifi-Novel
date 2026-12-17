import { Suspense } from "react"

import {
  HeaderAuthDesktopFallback,
  HeaderAuthDesktopSlot,
  HeaderAuthMobileFallback,
  HeaderAuthMobileSlot,
} from "@/components/layout/header-auth-slot"
import { SiteHeaderShell } from "@/components/layout/site-header-shell"
import { AnnouncementBannerSlot } from "@/features/notifications/announcement-banner-slot"

export function SiteHeader() {
  return (
    <>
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
      <Suspense fallback={null}>
        <AnnouncementBannerSlot />
      </Suspense>
    </>
  )
}
