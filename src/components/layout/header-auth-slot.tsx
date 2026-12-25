import "server-only"

import { cache } from "react"

import {
  HeaderAccountMenu,
  HeaderMobileSignInButton,
} from "@/components/layout/header-account-menu"
import { HeaderSignInLink } from "@/components/layout/header-sign-in-link"
import { Skeleton } from "@/components/ui/skeleton"
import { NotificationBell } from "@/features/notifications/notification-bell"
import { getActor } from "@/server/auth/get-actor"

const getCachedHeaderAuthenticated = cache(async (): Promise<boolean> => {
  const actor = await getActor()
  return actor !== null
})

export function HeaderAuthDesktopFallback() {
  return (
    <Skeleton
      aria-hidden="true"
      className="hidden h-8 w-28 rounded-lg motion-reduce:animate-none sm:inline-flex"
    />
  )
}

export function HeaderAuthMobileFallback() {
  return (
    <div aria-hidden="true" className="space-y-2">
      <Skeleton className="h-10 w-full rounded-lg motion-reduce:animate-none" />
    </div>
  )
}

export async function HeaderAuthDesktopSlot() {
  const isAuthenticated = await getCachedHeaderAuthenticated()
  if (!isAuthenticated) {
    return <HeaderSignInLink />
  }

  return (
    <div className="flex items-center gap-1.5">
      <NotificationBell />
      <div className="hidden sm:inline-flex">
        <HeaderAccountMenu variant="desktop" />
      </div>
    </div>
  )
}

export async function HeaderAuthMobileSlot() {
  const isAuthenticated = await getCachedHeaderAuthenticated()
  if (!isAuthenticated) {
    return <HeaderMobileSignInButton />
  }

  return <HeaderAccountMenu variant="mobile" />
}
