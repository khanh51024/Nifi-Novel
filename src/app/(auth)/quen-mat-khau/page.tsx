import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form"

export const metadata: Metadata = {
  title: t("auth.meta.forgotPasswordTitle"),
}

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />
}
