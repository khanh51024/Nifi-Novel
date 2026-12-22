import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AdminAnnouncementsView } from "@/features/admin/announcements/admin-announcements-view"
import { AdminForbiddenState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { requireAdminActor } from "@/features/admin/shared/require-admin-actor"

export const instant = false

export const metadata: Metadata = {
  title: t("admin.meta.announcementsTitle"),
  robots: { index: false, follow: false },
}

async function AdminAnnouncementsPageContent() {
  const access = await requireAdminActor("/admin/thong-bao")
  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }
  return <AdminAnnouncementsView />
}

export default function AdminAnnouncementsPage() {
  return (
    <Suspense fallback={<AdminListSkeleton />}>
      <AdminAnnouncementsPageContent />
    </Suspense>
  )
}
