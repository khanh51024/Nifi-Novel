"use client"

import { usePathname } from "next/navigation"
import { WifiOffIcon } from "lucide-react"

import { t } from "@/components/i18n/t"

export function OfflineBanner() {
  const pathname = usePathname()
  const isOnOfflinePage = pathname === "/ngoai-tuyen"

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-50 mx-auto max-w-2xl px-3">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-4 py-2.5 text-sm text-warning-text shadow-lg"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <WifiOffIcon aria-hidden="true" className="size-4 shrink-0" />
          <p className="min-w-0 font-medium leading-5">
            {t("offline.banner.message")}
          </p>
        </div>

        {!isOnOfflinePage ? (
          // Plain anchor avoids failed RSC soft-navigation fetches while offline; SW serves cached /ngoai-tuyen.
          <a
            href="/ngoai-tuyen"
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-warning-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("offline.banner.openLibrary")}
          </a>
        ) : null}
      </div>
    </div>
  )
}
