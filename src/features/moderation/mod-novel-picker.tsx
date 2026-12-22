"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import {
  AlertCircleIcon,
  BookOpenIcon,
  CheckIcon,
  ExternalLinkIcon,
  XIcon,
} from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { SearchInput } from "@/components/common/search-input"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  searchModNovels,
  shouldRetryModQuery,
} from "@/features/moderation/mod-api"

export interface ModPickedNovel {
  id: string
  slug: string
  title: string
}

export interface ModNovelPickerProps {
  inputId: string
  selectedNovel: ModPickedNovel | null
  onSelect: (novel: ModPickedNovel | null) => void
  disabled?: boolean
  error?: string
}

export function ModNovelPicker({
  inputId,
  selectedNovel,
  onSelect,
  disabled = false,
  error,
}: ModNovelPickerProps) {
  const [inputValue, setInputValue] = React.useState("")
  const [searchQuery, setSearchQuery] = React.useState("")
  const errorId = `${inputId}-error`

  const searchResult = useQuery({
    queryKey: ["mod", "novel-picker", searchQuery],
    enabled: searchQuery.length >= 2,
    queryFn: ({ signal }) => searchModNovels({ q: searchQuery, limit: 8, signal }),
    retry: shouldRetryModQuery,
  })

  const novels = searchResult.data ?? []

  return (
    <div className="space-y-2.5">
      {selectedNovel ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm"
          data-testid="mod-takedown-selected-novel"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <BookOpenIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="break-words font-medium text-foreground">
              {t("mod.takedown.picker.selectedLabel", {
                title: selectedNovel.title,
              })}
            </span>
            <Link
              href={`/truyen/${selectedNovel.slug}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              <span>{t("mod.takedown.openNovelLink")}</span>
              <ExternalLinkIcon aria-hidden="true" className="size-3" />
            </Link>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="min-h-9 shrink-0"
            onClick={() => onSelect(null)}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.takedown.picker.clearButton")}</span>
          </Button>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={inputId} className="text-xs font-medium text-foreground">
          {t("mod.takedown.picker.label")}
        </Label>
        <SearchInput
          id={inputId}
          value={inputValue}
          onValueChange={setInputValue}
          onSearch={setSearchQuery}
          debounceMs={300}
          minChars={2}
          disabled={disabled}
          label={t("mod.takedown.picker.label")}
          placeholder={t("mod.takedown.picker.placeholder")}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </div>

      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
        >
          <AlertCircleIcon
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0"
          />
          <span>{error}</span>
        </p>
      ) : null}

      {searchQuery.length >= 2 ? (
        <div className="space-y-2 rounded-lg border border-border/80 bg-background p-2.5">
          {searchResult.isLoading || searchResult.isFetching ? (
            <p
              aria-live="polite"
              className="text-xs text-muted-foreground"
            >
              {t("mod.takedown.picker.searching")}
            </p>
          ) : searchResult.error ? (
            <InlineAlert
              variant="error"
              description={
                searchResult.error instanceof Error
                  ? searchResult.error.message
                  : t("mod.errors.searchNovels")
              }
            />
          ) : novels.length === 0 ? (
            <div aria-live="polite" className="space-y-1 text-xs">
              <p className="font-medium text-foreground">
                {t("mod.takedown.picker.emptyTitle")}
              </p>
              <p className="text-muted-foreground">
                {t("mod.takedown.picker.emptyHint")}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p
                aria-live="polite"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("mod.takedown.picker.resultsCount", {
                  count: formatNumber(novels.length),
                })}
              </p>
              <ul className="max-h-56 divide-y divide-border/60 overflow-y-auto rounded-md border border-border/60">
                {novels.map((novel) => {
                  const isPicked = selectedNovel?.id === novel.id
                  return (
                    <li
                      key={novel.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="break-words font-medium text-foreground">
                          {novel.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className="break-all font-mono">
                            /truyen/{novel.slug}
                          </span>
                          {novel.isMature ? (
                            <Badge
                              variant="outline"
                              className="h-4 border-warning-border bg-warning-bg px-1 text-[10px] text-warning-text"
                            >
                              18+
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant={isPicked ? "secondary" : "outline"}
                        size="sm"
                        disabled={disabled}
                        className="min-h-9 shrink-0 text-xs"
                        onClick={() => {
                          onSelect({
                            id: novel.id,
                            slug: novel.slug,
                            title: novel.title,
                          })
                          setInputValue("")
                          setSearchQuery("")
                        }}
                      >
                        {isPicked ? (
                          <CheckIcon aria-hidden="true" className="size-3.5" />
                        ) : null}
                        <span>{t("mod.takedown.picker.selectButton")}</span>
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
