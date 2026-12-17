import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { MeListSkeleton } from "@/features/library/me-skeletons"
import { requireMeActor } from "@/features/library/require-me-actor"
import { NotificationsList } from "@/features/notifications/notifications-list"

export const metadata: Metadata = {
  title: t("library.meta.notificationsTitle"),
  robots: { index: false, follow: false },
}

async function NotificationsContent() {
  await requireMeActor("/me/thong-bao")
  return <NotificationsList />
}

export default function MeNotificationsPage() {
  return (
    <Suspense fallback={<MeListSkeleton />}>
      <NotificationsContent />
    </Suspense>
  )
}
