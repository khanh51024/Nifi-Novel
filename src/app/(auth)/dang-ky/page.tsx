import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { SignUpForm } from "@/features/auth/sign-up-form"

export const metadata: Metadata = {
  title: t("auth.meta.signUpTitle"),
}

export default function SignUpPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignUpForm />
    </Suspense>
  )
}
