"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { HomeIcon, ShieldAlertIcon } from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

function buildCurrentNextPath(
  pathname: string | null,
  searchParams: URLSearchParams | null,
  fallback = "/mod"
): string {
  const base = pathname && pathname.startsWith("/mod") ? pathname : fallback
  const query = searchParams?.toString()
  return query ? `${base}?${query}` : base
}

export function ModSignInRedirect() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()

  React.useEffect(() => {
    const nextPath = buildCurrentNextPath(pathname, searchParams)
    router.replace(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
  }, [pathname, searchParams, router])

  return null
}

export function ModMfaState({ nextPath }: { nextPath?: string }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const resolvedNext =
    nextPath ?? buildCurrentNextPath(pathname, searchParams)
  const mfaHref = `/xac-minh-mfa?next=${encodeURIComponent(resolvedNext)}`

  return (
    <div className="mx-auto max-w-xl py-8">
      <InlineAlert
        variant="warning"
        title={t("mod.layout.mfaTitle")}
        description={t("mod.layout.mfaDesc")}
        action={
          <Button asChild size="sm" variant="primary">
            <Link href={mfaHref} prefetch={false}>
              <ShieldAlertIcon aria-hidden="true" className="size-4" />
              <span>{t("mod.layout.mfaCta")}</span>
            </Link>
          </Button>
        }
      />
    </div>
  )
}

export function ModForbiddenState() {
  return (
    <div className="mx-auto max-w-xl space-y-4 py-8">
      <ErrorState
        code="FORBIDDEN"
        title={t("mod.layout.forbiddenTitle")}
        message={t("mod.layout.forbiddenDesc")}
      />
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild variant="primary" size="sm">
          <Link href="/">
            <HomeIcon aria-hidden="true" className="size-4" />
            <span>{t("common.actions.backHome")}</span>
          </Link>
        </Button>
      </div>
    </div>
  )
}
