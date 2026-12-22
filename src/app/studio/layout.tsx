import "@/components/i18n/register-studio"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { StudioSignInRedirect } from "@/features/studio/glossary/studio-guard"
import {
  StudioShellNav,
  StudioShellNavFallback,
} from "@/features/studio/novels/studio-shell-nav"
import { getActor } from "@/server/auth/get-actor"

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
}

async function StudioAuthSlot() {
  const actor = await getActor()
  if (!actor) {
    return <StudioSignInRedirect />
  }
  return null
}

export default function StudioLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:py-8">
      <Suspense fallback={null}>
        <StudioAuthSlot />
      </Suspense>

      <header className="space-y-3 border-b border-border pb-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("studio.layout.heading")}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("studio.layout.subheading")}
          </p>
        </div>
        <Suspense fallback={<StudioShellNavFallback />}>
          <StudioShellNav />
        </Suspense>
      </header>

      <div>{children}</div>
    </div>
  )
}
