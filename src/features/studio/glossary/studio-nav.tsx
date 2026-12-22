"use client"

import "@/components/i18n/register-studio"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import { BookTextIcon, MessageSquareWarningIcon } from "lucide-react"

import { t } from "@/components/i18n/t"

const NOVEL_STUDIO_RE = /^\/studio\/truyen\/([^/]+)(?:\/|$)/

export function StudioNavFallback() {
  return <div className="min-h-9 pb-1" aria-hidden="true" />
}

export function StudioNav() {
  const pathname = usePathname()
  const match = NOVEL_STUDIO_RE.exec(pathname)
  const novelId = match?.[1]

  if (!novelId) {
    return null
  }

  const basePath = `/studio/truyen/${encodeURIComponent(novelId)}`
  const items = [
    {
      href: `${basePath}/thuat-ngu`,
      label: t("studio.nav.glossary"),
      icon: BookTextIcon,
    },
    {
      href: `${basePath}/bao-loi-dich`,
      label: t("studio.nav.feedback"),
      icon: MessageSquareWarningIcon,
    },
  ]

  return (
    <nav
      aria-label={t("studio.nav.ariaLabel")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {items.map((item) => {
        const Icon = item.icon
        const isActive =
          pathname === item.href || pathname.startsWith(`${item.href}/`)

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              isActive
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            <span>{item.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
