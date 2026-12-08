import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { MfaVerifyPanel } from "@/features/auth/mfa-verify-panel"

export const metadata: Metadata = {
  title: t("auth.meta.mfaVerifyTitle"),
  robots: { index: false, follow: false },
}

export default function MfaVerifyPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <MfaVerifyPanel />
    </Suspense>
  )
}
