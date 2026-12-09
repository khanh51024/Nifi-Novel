import * as React from "react"
import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { NovelGrid } from "@/features/catalog/novel-grid"
import type { NovelCard } from "@/lib/contracts/catalog"

export interface NovelRailProps {
  id: string
  title: string
  subtitle?: string
  viewAllHref?: string
  novels: readonly NovelCard[]
  genreNames?: Readonly<Record<string, string>>
  cardVariant?: "default" | "compact" | "featured"
  preloadFirstCount?: number
}

export function NovelRail({
  id,
  title,
  subtitle,
  viewAllHref,
  novels,
  genreNames,
  cardVariant = "default",
  preloadFirstCount = 0,
}: NovelRailProps) {
  if (novels.length === 0) return null
  const headingId = `${id}-heading`

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2
            id={headingId}
            className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl"
          >
            {title}
          </h2>
          {subtitle ? (
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>

        {viewAllHref ? (
          <Button asChild variant="ghost" size="sm">
            <Link href={viewAllHref}>
              <span>{t("home.viewAll")}</span>
              <ArrowRightIcon aria-hidden="true" className="size-4" />
            </Link>
          </Button>
        ) : null}
      </div>

      <NovelGrid
        novels={novels}
        genreNames={genreNames}
        cardVariant={cardVariant}
        preloadFirstCount={preloadFirstCount}
      />
    </section>
  )
}
