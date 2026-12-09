import Link from "next/link"
import { HomeIcon, LogInIcon, SettingsIcon, ShieldAlertIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { MatureBadge } from "@/features/catalog/mature-badge"

export interface MatureGateProps {
  isAuthenticated: boolean
  novelSlug: string
  returnTo?: string
}

export function MatureGate({
  isAuthenticated,
  novelSlug,
  returnTo,
}: MatureGateProps) {
  const nextPath = returnTo ?? `/truyen/${novelSlug}`
  const signInHref = `/dang-nhap?next=${encodeURIComponent(nextPath)}`

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col justify-center px-4 py-12 sm:py-16">
      <Card>
        <CardHeader className="space-y-3 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <MatureBadge />
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
              <span>{t("novel.matureGateBadge")}</span>
            </span>
          </div>

          <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
            <h1 className="font-heading">{t("novel.matureGateTitle")}</h1>
          </CardTitle>

          <CardDescription className="text-base leading-relaxed text-muted-foreground">
            {isAuthenticated
              ? t("novel.matureGateMemberDesc")
              : t("novel.matureGateGuestDesc")}
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
          {isAuthenticated ? (
            <Button asChild variant="primary">
              <Link href="/me/cai-dat/noi-dung" prefetch={false}>
                <SettingsIcon aria-hidden="true" className="size-4" />
                <span>{t("novel.matureGateSettingsCta")}</span>
              </Link>
            </Button>
          ) : (
            <Button asChild variant="primary">
              <Link href={signInHref}>
                <LogInIcon aria-hidden="true" className="size-4" />
                <span>{t("novel.matureGateSignInCta")}</span>
              </Link>
            </Button>
          )}

          <Button asChild variant="outline">
            <Link href="/">
              <HomeIcon aria-hidden="true" className="size-4" />
              <span>{t("common.actions.backHome")}</span>
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
