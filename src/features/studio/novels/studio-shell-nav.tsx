"use client"

import "@/components/i18n/register-studio"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "cn"
import {
  BookOpenIcon,
  BookTextIcon,
  FilePenLineIcon,
  ListOrderedIcon,
  MessageSquareWarningIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"

const NOVEL_STUDIO_RE = /^\/studio\/truyen\/([^/]+)(?:\/|$)/

export function StudioShellNavFallback() {
  return <div className="min-h-9 pb-1" aria-hidden="true" />
}

export function StudioShellNav() {
  const pathname = usePathname()
  const match = NOVEL_STUDIO_RE.exec(pathname)
  const rawNovelId = match?.[1]
  const novelId = rawNovelId && rawNovelId !== "moi" ? rawNovelId : null

  const basePath = novelId
    ? `/studio/truyen/${encodeURIComponent(novelId)}`
    : null

  const items = [
    {
      href: "/studio",
      label: t("studio.novels.navMyNovels"),
      icon: BookOpenIcon,
      exact: true,
    },
    ...(basePath
      ? [
          {
            href: basePath,
            label: t("studio.novels.navNovelInfo"),
            icon: FilePenLineIcon,
            exact: true,
          },
          {
            href: `${basePath}/chuong`,
            label: t("studio.chapters.navLabel"),
            icon: ListOrderedIcon,
            exact: false,
          },
          {
            href: `${basePath}/thuat-ngu`,
            label: t("studio.nav.glossary"),
            icon: BookTextIcon,
            exact: false,
          },
          {
            href: `${basePath}/bao-loi-dich`,
            label: t("studio.nav.feedback"),
            icon: MessageSquareWarningIcon,
            exact: false,
          },
        ]
      : []),
  ]

  return (
    <nav
      aria-label={t("studio.nav.ariaLabel")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {items.map((item) => {
        const Icon = item.icon
        const isActive = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`)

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
