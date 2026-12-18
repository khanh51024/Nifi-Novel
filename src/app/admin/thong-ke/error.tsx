"use client"

import { AdminRouteError } from "@/features/admin/shared/admin-route-error"

export default function AdminStatsError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  return <AdminRouteError error={error} retry={retry} />
}
