import type { Metadata } from "next"
import Link from "next/link"
import { CompassIcon, HomeIcon, SearchIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export const metadata: Metadata = {
  title: t("novel.metaNotFoundTitle"),
  description: t("novel.metaNotFoundDesc"),
  robots: {
    index: false,
    follow: false,
  },
}

export default function NovelNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col justify-center px-4 py-12 sm:py-16">
      <Card>
        <CardHeader className="space-y-3 text-center sm:text-left">
          <div className="flex justify-center sm:justify-start">
            <Badge variant="secondary" className="gap-1.5">
              <CompassIcon aria-hidden="true" className="size-3.5" />
              <span>{t("novel.notFoundCode")}</span>
            </Badge>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
            <h1 className="font-heading">{t("novel.notFoundTitle")}</h1>
          </CardTitle>
          <CardDescription className="text-base leading-relaxed text-muted-foreground">
            {t("novel.notFoundDesc")}
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
          <Button asChild variant="primary">
            <Link href="/">
              <HomeIcon aria-hidden="true" className="size-4" />
              <span>{t("common.actions.backHome")}</span>
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/tim-kiem">
              <SearchIcon aria-hidden="true" className="size-4" />
              <span>{t("common.actions.exploreNovels")}</span>
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
