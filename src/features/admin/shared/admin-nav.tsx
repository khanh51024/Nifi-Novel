"use client"

import "@/components/i18n/register-admin"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { cn } from "cn"
import {
  BarChart3Icon,
  MegaphoneIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react"

import { useHydrated } from "@/components/common/use-hydrated"
import { formatNumber, t } from "@/components/i18n/t"
import {
  ADMIN_ALERTS_MAX_ITEMS,
  ADMIN_ALERTS_QUERY_KEY,
  ADMIN_ALERTS_STALE_TIME_MS,
  fetchAdminAlerts,
} from "@/features/admin/alerts/admin-alerts-api"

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
  const isHydrated = useHydrated()

  const openAlertsQuery = useQuery({
    queryKey: ADMIN_ALERTS_QUERY_KEY("open"),
    queryFn: ({ signal }) => fetchAdminAlerts("open", signal),
    staleTime: ADMIN_ALERTS_STALE_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })

  const openAlertCount =
    !isHydrated || openAlertsQuery.isError || !openAlertsQuery.data
      ? 0
      : openAlertsQuery.data.length

  return (
    <nav
      aria-label={t("admin.layout.navAria")}
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {ADMIN_NAV_ITEMS.map((item) => {
        const Icon = item.icon
        const isActive =
          pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`))
        const showAlertsBadge =
          item.href === "/admin/thong-ke" && openAlertCount > 0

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
            {showAlertsBadge ? (
              <>
                <span
                  aria-hidden="true"
                  data-testid="admin-nav-alerts-badge"
                  className={cn(
                    "ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-none font-semibold tabular-nums",
                    isActive
                      ? "bg-primary-foreground text-primary"
                      : "border border-warning-border bg-warning-bg text-warning-text"
                  )}
                >
                  {openAlertCount > 99 ? "99+" : formatNumber(openAlertCount)}
                </span>
                <span className="sr-only">
                  {" "}
                  {openAlertCount >= ADMIN_ALERTS_MAX_ITEMS
                    ? t("admin.alerts.navBadgeAriaCapped", {
                        count: formatNumber(ADMIN_ALERTS_MAX_ITEMS),
                      })
                    : openAlertCount > 99
                      ? t("admin.alerts.navBadgeAriaOverLimit")
                      : t("admin.alerts.navBadgeAria", {
                          count: formatNumber(openAlertCount),
                        })}
                </span>
              </>
            ) : null}
          </Link>
        )
      })}
    </nav>
  )
}
