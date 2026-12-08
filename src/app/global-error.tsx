"use client"

import * as React from "react"
import Link from "next/link"
import { HomeIcon, OctagonAlertIcon, RefreshCwIcon } from "lucide-react"

import { THEME_STORAGE_KEY } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { extractErrorDigest } from "@/features/legal/error-digest"
import "./globals.css"

export default function GlobalError({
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

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
      const valid =
        saved === "light" ||
        saved === "dark" ||
        saved === "sepia" ||
        saved === "system"
      const pref = valid ? saved : "system"
      const prefersDark =
        window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
      const resolved =
        pref === "system" ? (prefersDark ? "dark" : "light") : pref
      const root = document.documentElement
      root.setAttribute("data-theme", resolved)
      root.classList.toggle("dark", resolved === "dark")
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [])

  return (
    <html lang="vi" suppressHydrationWarning className="h-full antialiased">
      <body className="flex min-h-full flex-col items-center justify-center bg-background px-4 py-12 font-sans text-foreground">
        <title>{t("errorPages.global.pageTitle")}</title>
        <main className="w-full max-w-xl">
          <Card role="alert">
            <CardHeader className="space-y-3 text-center">
              <div
                aria-hidden="true"
                className="mx-auto flex size-11 items-center justify-center rounded-full bg-destructive-bg text-destructive-text"
              >
                <OctagonAlertIcon className="size-5" />
              </div>
              <CardTitle className="text-2xl font-bold tracking-tight">
                <h1 className="font-heading">{t("errorPages.global.title")}</h1>
              </CardTitle>
              <CardDescription className="text-base leading-relaxed text-muted-foreground">
                {t("errorPages.global.description")}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {digest ? (
                <p className="rounded-md bg-muted px-3 py-2 text-center font-mono text-xs text-muted-foreground">
                  {t("errorPages.global.digestLabel", { digest })}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => retry()}
                >
                  <RefreshCwIcon aria-hidden="true" className="size-4" />
                  <span>{t("errorPages.global.retryAction")}</span>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/" prefetch={false}>
                    <HomeIcon aria-hidden="true" className="size-4" />
                    <span>{t("errorPages.global.homeAction")}</span>
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </body>
    </html>
  )
}
