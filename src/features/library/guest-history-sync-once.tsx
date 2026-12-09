"use client"

import * as React from "react"

import { syncGuestHistoryOncePerSession } from "@/features/library/sync-guest-history"

export function GuestHistorySyncOnce({ userId }: { userId: string }) {
  React.useEffect(() => {
    void syncGuestHistoryOncePerSession(userId)
  }, [userId])

  return null
}
