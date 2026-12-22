import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AdminForbiddenState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { requireAdminActor } from "@/features/admin/shared/require-admin-actor"
import { AdminUsersView } from "@/features/admin/users/admin-users-view"

export const instant = false

export const metadata: Metadata = {
  title: t("admin.meta.usersTitle"),
  robots: { index: false, follow: false },
}

async function AdminUsersPageContent() {
  const access = await requireAdminActor("/admin/nguoi-dung")
  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }
  return <AdminUsersView currentUserId={access.actor.userId} />
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<AdminListSkeleton />}>
      <AdminUsersPageContent />
    </Suspense>
  )
}
