import "@/components/i18n/register-admin"

import { Suspense } from "react"
import type { Metadata } from "next"
import { ShieldCheckIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import {
  AdminForbiddenState,
  AdminMfaState,
  AdminSignInRedirect,
} from "@/features/admin/shared/admin-guard"
import { AdminNav, AdminNavFallback } from "@/features/admin/shared/admin-nav"
import { AdminShellSkeleton } from "@/features/admin/shared/admin-skeletons"
import { getAdminAccess } from "@/features/admin/shared/require-admin-actor"

export const metadata: Metadata = {
  title: t("admin.meta.layoutTitle"),
  robots: {
    index: false,
    follow: false,
  },
}

async function AdminLayoutShell({
  children,
}: {
  children: React.ReactNode
}) {
  const access = await getAdminAccess()

  if (access.status === "unauthenticated") {
    return (
      <Suspense fallback={null}>
        <AdminSignInRedirect />
      </Suspense>
    )
  }

  if (access.status === "forbidden") {
    return <AdminForbiddenState />
  }

  if (access.status === "mfa_required") {
    return (
      <Suspense fallback={null}>
        <AdminMfaState />
      </Suspense>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("admin.layout.heading")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("admin.layout.subheading")}
            </p>
          </div>
          <Badge
            variant="outline"
            className="h-6 gap-1 border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary"
          >
            <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
            <span>{t("admin.layout.roleAdmin")}</span>
          </Badge>
        </div>
        <Suspense fallback={<AdminNavFallback />}>
          <AdminNav />
        </Suspense>
      </header>

      <div>{children}</div>
    </div>
  )
}

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:py-8">
      <Suspense fallback={<AdminShellSkeleton />}>
        <AdminLayoutShell>{children}</AdminLayoutShell>
      </Suspense>
    </div>
  )
}
