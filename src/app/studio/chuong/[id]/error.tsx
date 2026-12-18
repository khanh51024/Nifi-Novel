"use client"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"

export default function StudioChapterEditorError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <ErrorState
      code="INTERNAL"
      title={t("studio.chapters.editor.errorTitle")}
      onRetry={reset}
    />
  )
}
