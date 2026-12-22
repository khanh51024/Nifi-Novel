"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ExternalLinkIcon, ShieldAlertIcon } from "lucide-react"

import { Banner } from "@/components/common/banner"
import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

export function StudioSignInRedirect() {
  const pathname = usePathname()
  const router = useRouter()

  React.useEffect(() => {
    const nextTarget = pathname && pathname.startsWith("/studio") ? pathname : "/studio"
    router.replace(`/dang-nhap?next=${encodeURIComponent(nextTarget)}`)
  }, [pathname, router])

  return null
}

export function StudioForbiddenState({
  novelSlug,
}: {
  novelSlug?: string
}) {
  return (
    <div className="space-y-4">
      <ErrorState
        code="FORBIDDEN"
        title={t("studio.layout.forbiddenTitle")}
        message={t("studio.layout.forbiddenDesc")}
      />
      <div className="flex flex-wrap justify-center gap-2">
        {novelSlug ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/truyen/${novelSlug}`}>{t("studio.layout.viewNovel")}</Link>
          </Button>
        ) : null}
        <Button asChild variant="primary" size="sm">
          <Link href="/">{t("common.actions.backHome")}</Link>
        </Button>
      </div>
    </div>
  )
}

export function StudioNovelBannerHeader({
  novelTitle,
  novelSlug,
  pageTitle,
  needsMfaBanner,
  mfaHref,
  rightSlot,
}: {
  novelTitle: string
  novelSlug: string
  pageTitle: string
  needsMfaBanner: boolean
  mfaHref: string
  rightSlot?: React.ReactNode
}) {
  return (
    <div className="space-y-4">
      {needsMfaBanner ? (
        <Banner
          variant="warning"
          title={t("studio.layout.mfaTitle")}
          message={t("studio.layout.mfaWarning")}
          className="rounded-lg border"
          action={
            <Button asChild size="sm" variant="outline">
              <Link href={mfaHref} prefetch={false}>
                <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
                <span>{t("studio.layout.mfaCta")}</span>
              </Link>
            </Button>
          }
        />
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            {t("studio.layout.novelLabel")}:{" "}
            <span className="font-semibold text-foreground">{novelTitle}</span>
          </p>
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {pageTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rightSlot}
          <Button asChild size="sm" variant="outline">
            <Link href={`/truyen/${novelSlug}`}>
              <span>{t("studio.layout.viewNovel")}</span>
              <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
