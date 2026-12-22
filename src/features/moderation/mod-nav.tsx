"use client"

import "@/components/i18n/register-mod"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import { FlagIcon, InboxIcon, ScaleIcon } from "lucide-react"

import { t } from "@/components/i18n/t"

const MOD_NAV_ITEMS = [
  {
    href: "/mod",
    labelKey: "mod.layout.navQueue" as const,
    icon: InboxIcon,
    exact: true,
  },
  {
    href: "/mod/bao-cao",
    labelKey: "mod.layout.navReports" as const,
    icon: FlagIcon,
    exact: false,
  },
  {
    href: "/mod/ban-quyen",
    labelKey: "mod.layout.navTakedown" as const,
    icon: ScaleIcon,
    exact: false,
  },
] as const

export function ModNavFallback() {
  return (
    <nav
      aria-label={t("mod.layout.navAria")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {MOD_NAV_ITEMS.map((item) => {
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

export function ModNav() {
  const pathname = usePathname()

  return (
    <nav
      aria-label={t("mod.layout.navAria")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {MOD_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        const isActive = item.exact
          ? pathname === item.href
          : pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`))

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
