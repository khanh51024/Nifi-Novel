"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { cn } from "cn"

import { t } from "@/components/i18n/t"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  buildRankingsHref,
  RANKING_TYPE_OPTIONS,
} from "@/features/rankings/ranking-params"
import type { RankingType } from "@/lib/contracts/catalog"

export interface RankingTypeNavProps {
  activeType: RankingType
}

export function RankingTypeNav({ activeType }: RankingTypeNavProps) {
  const router = useRouter()
  const selectId = "rankings-type-select"

  const handleSelectChange = (nextValue: string) => {
    const nextType = nextValue as RankingType
    if (nextType === activeType) return
    router.push(buildRankingsHref(nextType))
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5 sm:hidden">
        <Label
          htmlFor={selectId}
          className="text-sm font-medium text-muted-foreground"
        >
          {t("rankings.typeSelectLabel")}
        </Label>
        <Select value={activeType} onValueChange={handleSelectChange}>
          <SelectTrigger id={selectId} className="w-full bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANKING_TYPE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {t(option.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <nav
        aria-label={t("rankings.typeNavLabel")}
        className="hidden border-b border-border pb-3 sm:block"
      >
        <ul className="flex flex-wrap items-center gap-2">
          {RANKING_TYPE_OPTIONS.map((option) => {
            const isActive = option.value === activeType
            return (
              <li key={option.value}>
                <Link
                  href={buildRankingsHref(option.value)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-lg border px-3.5 py-1.5 text-sm font-medium",
                    isActive
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-muted hover:text-foreground"
                  )}
                >
                  {t(option.labelKey)}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
