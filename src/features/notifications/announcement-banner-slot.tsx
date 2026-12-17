import "server-only"

import { connection } from "next/server"

import { AnnouncementBannerBar } from "@/features/notifications/announcement-banner-bar"
import type { Announcement } from "@/lib/contracts/notifications"
import { listAnnouncements } from "@/server/services/notifications"

export async function AnnouncementBannerSlot() {
  await connection()

  let initialAnnouncements: Announcement[] = []
  try {
    initialAnnouncements = await listAnnouncements()
  } catch {
    initialAnnouncements = []
  }

  return <AnnouncementBannerBar initialAnnouncements={initialAnnouncements} />
}
