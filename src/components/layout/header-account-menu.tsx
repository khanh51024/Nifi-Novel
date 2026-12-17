"use client"

import * as React from "react"
import Link from "next/link"
import {
  BellIcon,
  BookmarkIcon,
  ChevronDownIcon,
  HeartIcon,
  HistoryIcon,
  LogOutIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  UserIcon,
} from "lucide-react"

import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { useCloseMobileMenu } from "@/components/layout/mobile-menu-context"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { authRequest, resolveAuthErrorMessage } from "@/features/auth/api"
import { clearGuestHistorySyncSessionFlag } from "@/features/library/sync-guest-history"
import { useUnreadCountStore } from "@/features/notifications/unread-count-store"
import {
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
} from "@/lib/contracts/account"

const ACCOUNT_MENU_ITEMS = [
  {
    href: "/me/thong-bao",
    labelKey: "nav.notifications" as const,
    icon: BellIcon,
  },
  {
    href: "/me/lich-su",
    labelKey: "nav.history" as const,
    icon: HistoryIcon,
  },
  {
    href: "/me/yeu-thich",
    labelKey: "nav.favorites" as const,
    icon: HeartIcon,
  },
  {
    href: "/me/dau-trang",
    labelKey: "nav.bookmarks" as const,
    icon: BookmarkIcon,
  },
  {
    href: "/me/cai-dat/giao-dien-doc",
    labelKey: "nav.readerSettings" as const,
    icon: SlidersHorizontalIcon,
  },
  {
    href: "/me/bao-mat",
    labelKey: "nav.securitySettings" as const,
    icon: ShieldCheckIcon,
  },
] as const

export function HeaderMobileSignInButton() {
  const closeMobileMenu = useCloseMobileMenu()

  return (
    <Button asChild variant="default" className="w-full">
      <Link href={accountPaths.signIn} onClick={closeMobileMenu}>
        <UserIcon aria-hidden="true" className="size-4" />
        <span>{t("common.actions.signIn")}</span>
      </Link>
    </Button>
  )
}

export function HeaderAccountMenu({
  variant,
}: {
  variant: "desktop" | "mobile"
}) {
  const closeMobileMenu = useCloseMobileMenu()
  const [signingOut, setSigningOut] = React.useState(false)

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)

    const result = await authRequest<AccountActionResponse>(
      accountEndpoints.signOut,
      { method: "POST" }
    )

    if (!result.ok && result.problem.code !== "UNAUTHENTICATED") {
      setSigningOut(false)
      notify.error(resolveAuthErrorMessage(result.problem))
      return
    }

    clearGuestHistorySyncSessionFlag()
    useUnreadCountStore.getState().reset()
    // Tải lại toàn trang có chủ đích: xóa cache Router/TanStack Query của phiên vừa đăng xuất.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/")
  }

  if (variant === "mobile") {
    return (
      <div className="flex flex-col gap-2">
        <p className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("nav.accountNavLabel")}
        </p>
        <nav aria-label={t("nav.accountNavLabel")} className="flex flex-col gap-1">
          {ACCOUNT_MENU_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeMobileMenu}
                className="flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>{t(item.labelKey)}</span>
              </Link>
            )
          })}
        </nav>
        <Button
          type="button"
          variant="destructive"
          loading={signingOut}
          onClick={() => void handleSignOut()}
          className="mt-1 w-full justify-start"
        >
          <LogOutIcon aria-hidden="true" className="size-4" />
          <span>{signingOut ? t("nav.signingOut") : t("nav.signOut")}</span>
        </Button>
      </div>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("nav.accountMenuLabel")}
          className="hidden min-w-28 justify-between gap-1.5 sm:inline-flex"
        >
          <span className="inline-flex items-center gap-1.5">
            <UserIcon aria-hidden="true" className="size-4" />
            <span>{t("nav.account")}</span>
          </span>
          <ChevronDownIcon aria-hidden="true" className="size-3.5 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>{t("nav.accountNavLabel")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {ACCOUNT_MENU_ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <DropdownMenuItem key={item.href} asChild>
              <Link href={item.href} className="cursor-pointer">
                <Icon aria-hidden="true" className="size-4" />
                <span>{t(item.labelKey)}</span>
              </Link>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={signingOut}
          onSelect={(event) => {
            event.preventDefault()
            void handleSignOut()
          }}
        >
          <LogOutIcon aria-hidden="true" className="size-4" />
          <span>{signingOut ? t("nav.signingOut") : t("nav.signOut")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
