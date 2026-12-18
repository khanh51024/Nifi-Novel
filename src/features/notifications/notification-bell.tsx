"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { BellIcon } from "lucide-react"

import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  abortUnreadCountRefresh,
  useUnreadCountStore,
} from "@/features/notifications/unread-count-store"

const MAX_DISPLAY_BADGE = 99
let mountedBellCount = 0

export function formatUnreadBadgeLabel(count: number | null): string | null {
  if (count === null || count <= 0) return null
  if (count > MAX_DISPLAY_BADGE) return "99+"
  return String(count)
}

export function getUnreadBellAriaLabel(count: number | null): string {
  if (count === null || count <= 0) {
    return t("notifications.bellAriaEmpty")
  }
  if (count > MAX_DISPLAY_BADGE) {
    return t("notifications.bellAriaOverLimit")
  }
  return t("notifications.bellAriaCount", { count: formatNumber(count) })
}

export interface NotificationBellProps {
  className?: string
}

/**
 * Header notification bell for authenticated members only.
 * Must only be mounted behind an auth check so guests never call /unread-count.
 */
export function NotificationBell({ className }: NotificationBellProps) {
  const pathname = usePathname()
  const count = useUnreadCountStore((state) => state.count)
  const refresh = useUnreadCountStore((state) => state.refresh)

  React.useEffect(() => {
    mountedBellCount += 1
    return () => {
      mountedBellCount = Math.max(0, mountedBellCount - 1)
      if (mountedBellCount === 0) {
        abortUnreadCountRefresh()
      }
    }
  }, [])

  React.useEffect(() => {
    void refresh()
  }, [pathname, refresh])

  React.useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [refresh])

  const badgeText = formatUnreadBadgeLabel(count)
  const ariaLabel = getUnreadBellAriaLabel(count)
  const isActive = pathname === "/me/thong-bao"

  return (
    <Button
      asChild
      variant={isActive ? "secondary" : "ghost"}
      size="icon"
      className={className}
    >
      <Link
        href="/me/thong-bao"
        aria-label={ariaLabel}
        aria-current={isActive ? "page" : undefined}
        className="relative min-h-9 min-w-9"
      >
        <BellIcon aria-hidden="true" className="size-4" />
        {badgeText ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex min-h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground tabular-nums shadow-2xs"
          >
            {badgeText}
          </span>
        ) : null}
      </Link>
    </Button>
  )
}
