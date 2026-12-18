"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import {
  BarChart3Icon,
  MegaphoneIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"

const ADMIN_NAV_ITEMS = [
  {
    href: "/admin/nguoi-dung",
    labelKey: "admin.layout.navUsers" as const,
    icon: UsersIcon,
    prefetch: undefined,
  },
  {
    href: "/admin/cau-hinh",
    labelKey: "admin.layout.navConfig" as const,
    icon: SettingsIcon,
    prefetch: false as const,
  },
  {
    href: "/admin/thong-ke",
    labelKey: "admin.layout.navStats" as const,
    icon: BarChart3Icon,
    prefetch: false as const,
  },
  {
    href: "/admin/thong-bao",
    labelKey: "admin.layout.navAnnouncements" as const,
    icon: MegaphoneIcon,
    prefetch: undefined,
  },
] as const

export function AdminNavFallback() {
  return (
    <nav
      aria-label={t("admin.layout.navAria")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {ADMIN_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={item.prefetch}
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

export function AdminNav() {
  const pathname = usePathname()

  return (
    <nav
      aria-label={t("admin.layout.navAria")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {ADMIN_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        const isActive =
          pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`))

        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={item.prefetch}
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
