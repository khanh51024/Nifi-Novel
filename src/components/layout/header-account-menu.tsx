"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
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
import type { HeaderAccountDropdownProps } from "@/components/layout/header-account-dropdown"
import { useCloseMobileMenu } from "@/components/layout/mobile-menu-context"
import { isReaderChapterPath } from "@/components/layout/reader-route"
import { Button } from "@/components/ui/button"
import { authRequest, resolveAuthErrorMessage } from "@/features/auth/api"
import { clearGuestHistorySyncSessionFlag } from "@/features/library/sync-guest-history"
import { clearOfflineProgressQueue } from "@/features/offline/progress-queue"
import { clearPrivateVariantPreference } from "@/features/reader/private-variant-preference"
import { useUnreadCountStore } from "@/features/notifications/unread-count-store"
import {
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
} from "@/lib/contracts/account"

type AccountDropdownComponent = React.ComponentType<HeaderAccountDropdownProps>

let accountDropdownLoader: Promise<AccountDropdownComponent> | null = null

function loadAccountDropdown(): Promise<AccountDropdownComponent> {
  if (!accountDropdownLoader) {
    accountDropdownLoader = import(
      "@/components/layout/header-account-dropdown"
    )
      .then((mod) => mod.HeaderAccountDropdown)
      .catch((error) => {
        accountDropdownLoader = null
        throw error
      })
  }
  return accountDropdownLoader
}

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
  const pathname = usePathname()
  const disablePrefetch = isReaderChapterPath(pathname)

  return (
    <Button asChild variant="default" className="w-full">
      <Link
        href={accountPaths.signIn}
        prefetch={disablePrefetch ? false : undefined}
        onClick={closeMobileMenu}
      >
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
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const [signingOut, setSigningOut] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [AccountDropdown, setAccountDropdown] =
    React.useState<AccountDropdownComponent | null>(null)

  const preloadDropdown = React.useCallback(() => {
    if (AccountDropdown) return
    void loadAccountDropdown()
      .then((Comp) => {
        setAccountDropdown(() => Comp)
      })
      .catch(() => {
        // Chunk load failed; loader was reset so the next interaction can retry.
      })
  }, [AccountDropdown])

  const openOrToggleDropdown = React.useCallback(
    (forceOpen = false) => {
      if (AccountDropdown) {
        setMenuOpen((prev) => (forceOpen ? true : !prev))
        return
      }
      void loadAccountDropdown()
        .then((Comp) => {
          setAccountDropdown(() => Comp)
          setMenuOpen(true)
        })
        .catch(() => {
          // Keep trigger clickable for retry.
        })
    },
    [AccountDropdown]
  )

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      openOrToggleDropdown(true)
    }
  }

  const handleSignOut = React.useCallback(async () => {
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
    clearOfflineProgressQueue()
    clearPrivateVariantPreference()
    useUnreadCountStore.getState().reset()
    // Tải lại toàn trang có chủ đích: xóa cache Router/TanStack Query của phiên vừa đăng xuất.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/")
  }, [signingOut])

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
    <span className="relative hidden sm:inline-flex">
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        size="sm"
        aria-label={t("nav.accountMenuLabel")}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className="min-w-28 justify-between gap-1.5"
        onPointerEnter={preloadDropdown}
        onFocus={preloadDropdown}
        onTouchStart={preloadDropdown}
        onClick={() => openOrToggleDropdown(false)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="inline-flex items-center gap-1.5">
          <UserIcon aria-hidden="true" className="size-4" />
          <span>{t("nav.account")}</span>
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-3.5 opacity-70" />
      </Button>
      {AccountDropdown ? (
        <AccountDropdown
          open={menuOpen}
          onOpenChange={setMenuOpen}
          items={ACCOUNT_MENU_ITEMS}
          signingOut={signingOut}
          onSignOut={() => void handleSignOut()}
          returnFocusToRef={triggerRef}
        />
      ) : null}
    </span>
  )
}
