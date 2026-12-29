"use client"

import {
  parseAnnouncementList,
  parseUnreadCount,
} from "@/components/common/client-validators"
import type { Announcement, UnreadCount } from "@/lib/contracts/notifications"

export class NotificationsLightApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "NotificationsLightApiError"
    this.status = status
  }
}

export async function fetchAnnouncementsLight(
  signal?: AbortSignal
): Promise<Announcement[]> {
  let response: Response
  try {
    response = await fetch("/api/v1/announcements", {
      method: "GET",
      credentials: "same-origin",
      signal,
    })
  } catch {
    throw new NotificationsLightApiError(0, "Network error")
  }

  if (!response.ok) {
    throw new NotificationsLightApiError(
      response.status,
      `HTTP ${response.status}`
    )
  }

  const raw: unknown = await response.json()
  const parsed = parseAnnouncementList(raw)
  if (!parsed) {
    throw new NotificationsLightApiError(
      response.status,
      "Invalid announcements payload"
    )
  }
  return parsed
}

export async function fetchUnreadCountLight(
  signal?: AbortSignal
): Promise<UnreadCount> {
  let response: Response
  try {
    response = await fetch("/api/v1/me/notifications/unread-count", {
      method: "GET",
      credentials: "same-origin",
      signal,
    })
  } catch {
    throw new NotificationsLightApiError(0, "Network error")
  }

  if (!response.ok) {
    throw new NotificationsLightApiError(
      response.status,
      `HTTP ${response.status}`
    )
  }

  const raw: unknown = await response.json()
  const parsed = parseUnreadCount(raw)
  if (!parsed) {
    throw new NotificationsLightApiError(
      response.status,
      "Invalid unread count payload"
    )
  }
  return parsed
}
