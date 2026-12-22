import "server-only"

import { connection } from "next/server"

import { MaintenanceBanner } from "@/components/common/maintenance-banner"
import { AnnouncementBannerBar } from "@/features/notifications/announcement-banner-bar"
import type { PublicFeatureFlags } from "@/lib/contracts/config"
import type { Announcement } from "@/lib/contracts/notifications"
import { getPublicFeatureFlags } from "@/server/services/feature-flags"
import { listAnnouncements } from "@/server/services/notifications"

const DEFAULT_PUBLIC_FLAGS: PublicFeatureFlags = {
  maintenance: false,
  giphy: true,
}

export async function AnnouncementBannerSlot() {
  await connection()

  const [initialFlags, initialAnnouncements] = await Promise.all([
    getPublicFeatureFlags().catch((): PublicFeatureFlags => DEFAULT_PUBLIC_FLAGS),
    listAnnouncements().catch((): Announcement[] => []),
  ])

  return (
    <>
      <MaintenanceBanner initialFlags={initialFlags} />
      <AnnouncementBannerBar initialAnnouncements={initialAnnouncements} />
    </>
  )
}
