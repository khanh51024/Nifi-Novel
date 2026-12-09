"use client"

import { t } from "@/components/i18n/t"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { SearchQuery } from "@/lib/schemas/catalog"

export type CatalogSort = SearchQuery["sort"]

const SORT_OPTIONS: ReadonlyArray<{
  value: CatalogSort
  labelKey:
    | "search.sortOptions.updated"
    | "search.sortOptions.relevance"
    | "search.sortOptions.trending"
    | "search.sortOptions.views"
    | "search.sortOptions.favorites"
    | "search.sortOptions.rating"
    | "search.sortOptions.new"
}> = [
  { value: "updated", labelKey: "search.sortOptions.updated" },
  { value: "relevance", labelKey: "search.sortOptions.relevance" },
  { value: "trending", labelKey: "search.sortOptions.trending" },
  { value: "views", labelKey: "search.sortOptions.views" },
  { value: "favorites", labelKey: "search.sortOptions.favorites" },
  { value: "rating", labelKey: "search.sortOptions.rating" },
  { value: "new", labelKey: "search.sortOptions.new" },
]

export interface SortSelectProps {
  value: CatalogSort
  onValueChange: (nextSort: CatalogSort) => void
  id?: string
  disabled?: boolean
}

export function SortSelect({
  value,
  onValueChange,
  id = "catalog-sort-select",
  disabled = false,
}: SortSelectProps) {
  return (
    <div className="flex items-center gap-2">
      <Label
        htmlFor={id}
        className="shrink-0 text-sm font-medium text-muted-foreground"
      >
        {t("search.sortLabel")}
      </Label>
      <Select
        value={value}
        onValueChange={(next) => onValueChange(next as CatalogSort)}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="min-w-44 bg-background">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORT_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {t(option.labelKey)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
