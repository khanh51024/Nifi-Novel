import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { GuestHistorySyncOnce } from "@/features/library/guest-history-sync-once"
import { MeNav, MeNavFallback } from "@/features/library/me-nav"
import { getActor } from "@/server/auth/get-actor"

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
}

async function MeAuthSyncSlot() {
  const actor = await getActor()
  if (!actor) return null
  return <GuestHistorySyncOnce userId={actor.userId} />
}

export default function MeLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6 overflow-x-clip px-4 py-6 sm:py-8">
      <Suspense fallback={null}>
        <MeAuthSyncSlot />
      </Suspense>

      <header className="min-w-0 max-w-full space-y-3 border-b border-border pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("library.nav.accountHeading")}
        </p>
        <Suspense fallback={<MeNavFallback />}>
          <MeNav />
        </Suspense>
      </header>

      <div className="min-w-0">{children}</div>
    </div>
  )
}
