"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import {
  BellIcon,
  BookmarkIcon,
  HeartIcon,
  HistoryIcon,
  LanguagesIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"

const ME_NAV_ITEMS = [
  {
    href: "/me/thong-bao",
    labelKey: "library.nav.notifications" as const,
    icon: BellIcon,
  },
  {
    href: "/me/lich-su",
    labelKey: "library.nav.history" as const,
    icon: HistoryIcon,
  },
  {
    href: "/me/yeu-thich",
    labelKey: "library.nav.favorites" as const,
    icon: HeartIcon,
  },
  {
    href: "/me/dau-trang",
    labelKey: "library.nav.bookmarks" as const,
    icon: BookmarkIcon,
  },
  {
    href: "/me/ho-so-dich",
    labelKey: "library.nav.translationProfiles" as const,
    icon: LanguagesIcon,
  },
  {
    href: "/me/cai-dat/giao-dien-doc",
    labelKey: "library.nav.readerSettings" as const,
    icon: SlidersHorizontalIcon,
  },
  {
    href: "/me/cai-dat/noi-dung",
    labelKey: "library.nav.matureSettings" as const,
    icon: ShieldAlertIcon,
  },
  {
    href: "/me/bao-mat",
    labelKey: "library.nav.securitySettings" as const,
    icon: ShieldCheckIcon,
  },
] as const

export function MeNavFallback() {
  return (
    <nav
      aria-label={t("library.nav.ariaLabel")}
      className="flex flex-wrap items-center gap-1.5 pb-1"
    >
      {ME_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        return (
          <Link
            key={item.href}
            href={item.href}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Icon aria-hidden="true" className="size-4" />
            <span>{t(item.labelKey)}</span>
          </Link>
        )
      })}
    </nav>
  )
}

export function MeNav() {
  const pathname = usePathname()

  return (
    <nav
      aria-label={t("library.nav.ariaLabel")}
      className="flex flex-wrap items-center gap-1.5 pb-1"
    >
      {ME_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        const isActive =
          pathname === item.href || pathname?.startsWith(`${item.href}/`)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              isActive
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            <span>{t(item.labelKey)}</span>
          </Link>
        )
      })}
    </nav>
  )
}
