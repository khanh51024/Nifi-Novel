"use client"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"

export default function StudioNovelEditorError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <ErrorState
      code="INTERNAL"
      title={t("common.states.errorTitle")}
      onRetry={reset}
    />
  )
}
