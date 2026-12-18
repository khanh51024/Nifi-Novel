"use client"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"

export default function StudioHomeError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <ErrorState
      code="INTERNAL"
      title={t("studio.novels.list.errorTitle")}
      onRetry={reset}
    />
  )
}
