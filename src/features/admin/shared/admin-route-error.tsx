"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import Link from "next/link"
import { HomeIcon } from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { extractErrorDigest } from "@/features/legal/error-digest"

export function AdminRouteError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  const digest = extractErrorDigest(error)

  React.useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col justify-center py-8">
      <Card>
        <CardContent className="space-y-4 pt-2">
          <ErrorState
            title={t("errorPages.boundary.title")}
            message={t("errorPages.boundary.description")}
            onRetry={() => retry()}
          />
          {digest ? (
            <p className="text-center font-mono text-xs text-muted-foreground">
              {t("errorPages.boundary.digestLabel", { digest })}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/nguoi-dung">
                {t("admin.layout.backToUsers")}
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <HomeIcon aria-hidden="true" className="size-3.5" />
                <span>{t("common.actions.backHome")}</span>
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
