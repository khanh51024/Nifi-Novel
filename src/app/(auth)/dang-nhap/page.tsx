import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { SignInForm } from "@/features/auth/sign-in-form"

export const metadata: Metadata = {
  title: t("auth.meta.signInTitle"),
}

export default function SignInPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignInForm />
    </Suspense>
  )
}
