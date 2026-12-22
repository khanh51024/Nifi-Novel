import "@/components/i18n/register-mod"

import { Suspense } from "react"
import type { Metadata } from "next"
import { ShieldCheckIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import {
  ModForbiddenState,
  ModMfaState,
  ModSignInRedirect,
} from "@/features/moderation/mod-guard"
import { ModNav, ModNavFallback } from "@/features/moderation/mod-nav"
import { ModShellSkeleton } from "@/features/moderation/mod-skeletons"
import { getModAccess } from "@/features/moderation/require-mod-actor"

export const metadata: Metadata = {
  title: t("mod.meta.layoutTitle"),
  robots: {
    index: false,
    follow: false,
  },
}

async function ModLayoutShell({
  children,
}: {
  children: React.ReactNode
}) {
  const access = await getModAccess()

  if (access.status === "unauthenticated") {
    return (
      <Suspense fallback={null}>
        <ModSignInRedirect />
      </Suspense>
    )
  }

  if (access.status === "forbidden") {
    return <ModForbiddenState />
  }

  if (access.status === "mfa_required") {
    return (
      <Suspense fallback={null}>
        <ModMfaState />
      </Suspense>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("mod.layout.heading")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("mod.layout.subheading")}
            </p>
          </div>
          <Badge
            variant="outline"
            className="h-6 gap-1 border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary"
          >
            <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
            <span>
              {access.isAdmin
                ? t("mod.layout.roleAdmin")
                : t("mod.layout.roleModerator")}
            </span>
          </Badge>
        </div>
        <Suspense fallback={<ModNavFallback />}>
          <ModNav />
        </Suspense>
      </header>

      <div>{children}</div>
    </div>
  )
}

export default function ModLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:py-8">
      <Suspense fallback={<ModShellSkeleton />}>
        <ModLayoutShell>{children}</ModLayoutShell>
      </Suspense>
    </div>
  )
}
