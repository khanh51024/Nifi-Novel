import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { AdminForbiddenState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { requireAdminActor } from "@/features/admin/shared/require-admin-actor"

export const instant = false

export const metadata: Metadata = {
  title: t("admin.meta.layoutTitle"),
  robots: { index: false, follow: false },
}

async function AdminIndexRedirect() {
  const access = await requireAdminActor("/admin")
  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }
  redirect("/admin/nguoi-dung")
}

export default function AdminIndexPage() {
  return (
    <Suspense fallback={<AdminListSkeleton />}>
      <AdminIndexRedirect />
    </Suspense>
  )
}
