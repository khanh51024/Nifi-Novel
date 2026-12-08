import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { SecuritySettingsPanel } from "@/features/auth/security-settings-panel"

export const metadata: Metadata = {
  title: t("auth.meta.securityTitle"),
  robots: { index: false, follow: false },
}

export default function SecuritySettingsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-10">
      <Suspense fallback={<AuthCardSkeleton />}>
        <SecuritySettingsPanel />
      </Suspense>
    </div>
  )
}
