"use client"

import { ModRouteError } from "@/features/moderation/mod-route-error"

export default function ModReportsError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  return <ModRouteError error={error} retry={retry} />
}
