import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AdminConfigView } from "@/features/admin/config/admin-config-view"
import { AdminForbiddenState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { requireAdminActor } from "@/features/admin/shared/require-admin-actor"

export const instant = false

export const metadata: Metadata = {
  title: t("admin.meta.configTitle"),
  robots: { index: false, follow: false },
}

async function AdminConfigPageContent() {
  const access = await requireAdminActor("/admin/cau-hinh")
  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }
  return <AdminConfigView />
}

export default function AdminConfigPage() {
  return (
    <Suspense fallback={<AdminListSkeleton />}>
      <AdminConfigPageContent />
    </Suspense>
  )
}
