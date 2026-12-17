"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"

import { t } from "@/components/i18n/t"

const SETTINGS_TABS = [
  {
    href: "/me/cai-dat/giao-dien-doc",
    labelKey: "settings.tabs.reader" as const,
  },
  {
    href: "/me/cai-dat/giong-doc",
    labelKey: "settings.tabs.voice" as const,
  },
  {
    href: "/me/cai-dat/thong-bao",
    labelKey: "settings.tabs.notify" as const,
  },
  {
    href: "/me/cai-dat/noi-dung",
    labelKey: "settings.tabs.mature" as const,
  },
  {
    href: "/me/bao-mat",
    labelKey: "settings.tabs.security" as const,
  },
] as const

export function SettingsTabsNav() {
  const pathname = usePathname()

  return (
    <nav
      aria-label={t("settings.tabs.ariaLabel")}
      className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
    >
      {SETTINGS_TABS.map((tab) => {
        const isActive = pathname === tab.href
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              isActive
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {t(tab.labelKey)}
          </Link>
        )
      })}
    </nav>
  )
}
