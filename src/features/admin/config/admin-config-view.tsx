"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import {
  BanIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  StickerIcon,
  TagIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  ADMIN_CONFIG_QUERY_KEYS,
  fetchAdminConfig,
} from "@/features/admin/config/admin-config-api"
import { AiQuotaTab } from "@/features/admin/config/ai-quota-tab"
import { BannedTermsTab } from "@/features/admin/config/banned-terms-tab"
import { FeaturesTab } from "@/features/admin/config/features-tab"
import { GenresTab } from "@/features/admin/config/genres-tab"
import { StickersTab } from "@/features/admin/config/stickers-tab"
import { shouldRetryAdminQuery } from "@/features/admin/shared/admin-api"

type ConfigTabKey =
  | "ai-quota"
  | "features"
  | "genres"
  | "stickers"
  | "banned-terms"

const VALID_TABS = new Set<ConfigTabKey>([
  "ai-quota",
  "features",
  "genres",
  "stickers",
  "banned-terms",
])

export function AdminConfigView() {
  const [activeTab, setActiveTab] = React.useState<ConfigTabKey>("ai-quota")

  const configQuery = useQuery({
    queryKey: ADMIN_CONFIG_QUERY_KEYS.config,
    queryFn: ({ signal }) => fetchAdminConfig(signal),
    retry: shouldRetryAdminQuery,
  })

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("admin.config.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("admin.config.description")}
        </p>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (VALID_TABS.has(value as ConfigTabKey)) {
            setActiveTab(value as ConfigTabKey)
          }
        }}
        className="space-y-4"
      >
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto p-1 sm:w-fit">
          <TabsTrigger value="ai-quota" className="min-h-9 shrink-0 px-3 py-1.5">
            <SparklesIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.tabs.aiQuota")}</span>
          </TabsTrigger>
          <TabsTrigger value="features" className="min-h-9 shrink-0 px-3 py-1.5">
            <SlidersHorizontalIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.tabs.features")}</span>
          </TabsTrigger>
          <TabsTrigger value="genres" className="min-h-9 shrink-0 px-3 py-1.5">
            <TagIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.tabs.genres")}</span>
          </TabsTrigger>
          <TabsTrigger value="stickers" className="min-h-9 shrink-0 px-3 py-1.5">
            <StickerIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.tabs.stickers")}</span>
          </TabsTrigger>
          <TabsTrigger
            value="banned-terms"
            className="min-h-9 shrink-0 px-3 py-1.5"
          >
            <BanIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.tabs.bannedTerms")}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ai-quota" className="space-y-4">
          <AiQuotaTab
            data={configQuery.data}
            isLoading={configQuery.isLoading}
            isFetching={configQuery.isFetching}
            error={configQuery.error}
            onRefresh={() => void configQuery.refetch()}
          />
        </TabsContent>

        <TabsContent value="features" className="space-y-4">
          <FeaturesTab
            data={configQuery.data}
            isLoading={configQuery.isLoading}
            isFetching={configQuery.isFetching}
            error={configQuery.error}
            onRefresh={() => void configQuery.refetch()}
          />
        </TabsContent>

        <TabsContent value="genres" className="space-y-4">
          <GenresTab />
        </TabsContent>

        <TabsContent value="stickers" className="space-y-4">
          <StickersTab />
        </TabsContent>

        <TabsContent value="banned-terms" className="space-y-4">
          <BannedTermsTab />
        </TabsContent>
      </Tabs>
    </section>
  )
}
