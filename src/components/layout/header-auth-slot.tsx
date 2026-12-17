import "server-only"

import { cache } from "react"
import Link from "next/link"
import { UserIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import {
  HeaderAccountMenu,
  HeaderMobileSignInButton,
} from "@/components/layout/header-account-menu"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { NotificationBell } from "@/features/notifications/notification-bell"
import { accountPaths } from "@/lib/contracts/account"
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
    return (
      <Button
        asChild
        variant="outline"
        size="sm"
        className="hidden min-w-28 sm:inline-flex"
      >
        <Link href={accountPaths.signIn}>
          <UserIcon aria-hidden="true" className="size-4" />
          <span>{t("common.actions.signIn")}</span>
        </Link>
      </Button>
    )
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
