"use client"

import "@/components/i18n/register-help"

import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon, SearchXIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { SearchInput } from "@/components/common/search-input"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  HELP_CATEGORIES,
  type HelpCategoryKey,
  type HelpFaqItemConfig,
} from "@/features/legal/help-data"

interface ResolvedFaqItem {
  id: string
  category: HelpCategoryKey
  categoryLabel: string
  question: string
  answer: string
  searchText: string
}

function normalizeVietnamese(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim()
}

function resolveFaqItems(items: readonly HelpFaqItemConfig[], categoryLabel: string): ResolvedFaqItem[] {
  return items.map((item) => {
    const question = t(item.questionKey)
    const answer = t(item.answerKey)
    return {
      id: item.id,
      category: item.category,
      categoryLabel,
      question,
      answer,
      searchText: normalizeVietnamese(`${categoryLabel} ${question} ${answer}`),
    }
  })
}

function FaqAccordionList({
  items,
  openMap,
  onToggle,
  showCategoryBadge = false,
}: {
  items: readonly ResolvedFaqItem[]
  openMap: Record<string, boolean>
  onToggle: (id: string) => void
  showCategoryBadge?: boolean
}) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-card">
      {items.map((item) => {
        const isOpen = Boolean(openMap[item.id])
        const buttonId = `faq-trigger-${item.id}`
        const panelId = `faq-panel-${item.id}`

        return (
          <div key={item.id} className="px-4 sm:px-5">
            <h3>
              <button
                id={buttonId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => onToggle(item.id)}
                className="flex min-h-12 w-full items-center justify-between gap-3 py-3.5 text-left text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:rounded-md sm:text-base"
              >
                <span className="flex flex-col gap-1">
                  {showCategoryBadge ? (
                    <Badge variant="outline" className="w-fit text-[11px]">
                      {item.categoryLabel}
                    </Badge>
                  ) : null}
                  <span>{item.question}</span>
                </span>
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                    isOpen && "rotate-180 text-foreground"
                  )}
                />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              hidden={!isOpen}
              className="pb-4 text-sm leading-relaxed text-muted-foreground"
            >
              {item.answer}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function HelpFaqBrowser() {
  const [activeTab, setActiveTab] = React.useState<HelpCategoryKey>("account")
  const [rawQuery, setRawQuery] = React.useState("")
  const [appliedQuery, setAppliedQuery] = React.useState("")
  const [openMap, setOpenMap] = React.useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const category of HELP_CATEGORIES) {
      const firstItem = category.items[0]
      if (firstItem) {
        initial[firstItem.id] = true
      }
    }
    return initial
  })

  const categories = React.useMemo(
    () =>
      HELP_CATEGORIES.map((category) => {
        const label = t(category.labelKey)
        return {
          key: category.key,
          label,
          items: resolveFaqItems(category.items, label),
        }
      }),
    []
  )

  const allItems = React.useMemo(
    () => categories.flatMap((category) => category.items),
    [categories]
  )

  const normalizedQuery = React.useMemo(
    () => normalizeVietnamese(appliedQuery),
    [appliedQuery]
  )
  const isFiltering = normalizedQuery.length >= 2

  const filteredItems = React.useMemo(() => {
    if (!isFiltering) return []
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean)
    return allItems.filter((item) =>
      tokens.every((token) => item.searchText.includes(token))
    )
  }, [allItems, isFiltering, normalizedQuery])

  const handleToggle = React.useCallback((id: string) => {
    setOpenMap((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }, [])

  const handleValueChange = React.useCallback((nextValue: string) => {
    setRawQuery(nextValue)
    if (nextValue.trim().length < 2) {
      setAppliedQuery("")
    }
  }, [])

  const handleClearFilter = React.useCallback(() => {
    setRawQuery("")
    setAppliedQuery("")
  }, [])

  return (
    <div className="space-y-5">
      <SearchInput
        value={rawQuery}
        onValueChange={handleValueChange}
        onSearch={setAppliedQuery}
        onSubmitQuery={setAppliedQuery}
        label={t("help.searchLabel")}
        placeholder={t("help.searchPlaceholder")}
        debounceMs={200}
        minChars={2}
      />

      {isFiltering ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {t("help.searchResultCount", { count: filteredItems.length })}
            </p>
            {filteredItems.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearFilter}
              >
                {t("common.actions.clearFilters")}
              </Button>
            ) : null}
          </div>

          {filteredItems.length > 0 ? (
            <FaqAccordionList
              items={filteredItems}
              openMap={openMap}
              onToggle={handleToggle}
              showCategoryBadge
            />
          ) : (
            <EmptyState
              icon={<SearchXIcon className="size-5" />}
              title={t("help.emptyTitle")}
              description={t("help.emptyDesc", { query: appliedQuery.trim() })}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilter}
                >
                  {t("common.actions.clearFilters")}
                </Button>
              }
            />
          )}
        </div>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as HelpCategoryKey)}
          className="space-y-4"
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 p-1 group-data-horizontal/tabs:h-auto">
            {categories.map((category) => (
              <TabsTrigger
                key={category.key}
                value={category.key}
                className="h-auto min-h-9 flex-none px-3 py-1.5 whitespace-normal sm:whitespace-nowrap"
              >
                {category.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {categories.map((category) => (
            <TabsContent key={category.key} value={category.key}>
              <FaqAccordionList
                items={category.items}
                openMap={openMap}
                onToggle={handleToggle}
              />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  )
}
