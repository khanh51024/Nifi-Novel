import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AdminForbiddenState } from "@/features/admin/shared/admin-guard"
import { requireAdminActor } from "@/features/admin/shared/require-admin-actor"
import { AdminStatsView } from "@/features/admin/stats/admin-stats-view"
import { StatsSkeleton } from "@/features/admin/stats/stats-skeleton"

export const instant = false

export const metadata: Metadata = {
  title: t("admin.meta.statsTitle"),
  robots: { index: false, follow: false },
}

async function AdminStatsPageContent() {
  const access = await requireAdminActor("/admin/thong-ke")
  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }
  return <AdminStatsView />
}

export default function AdminStatsPage() {
  return (
    <Suspense fallback={<StatsSkeleton />}>
      <AdminStatsPageContent />
    </Suspense>
  )
}
