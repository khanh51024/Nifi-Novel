import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { ResetPasswordForm } from "@/features/auth/reset-password-form"

export const metadata: Metadata = {
  title: t("auth.meta.resetPasswordTitle"),
  robots: { index: false, follow: false },
}

export default function ResetPasswordPage() {
  return <ResetPasswordForm />
}
