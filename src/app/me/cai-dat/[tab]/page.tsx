import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { t } from "@/components/i18n/t"
import { MatureSettingsTab } from "@/features/library/mature-settings-tab"
import { MeSettingsSkeleton } from "@/features/library/me-skeletons"
import { ReaderSettingsTab } from "@/features/library/reader-settings-tab"
import { requireMeActor } from "@/features/library/require-me-actor"
import { SettingsTabsNav } from "@/features/library/settings-tabs-nav"
import { getSettings } from "@/server/services/library"

export function generateStaticParams() {
  return [{ tab: "giao-dien-doc" }, { tab: "noi-dung" }]
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tab: string }>
}): Promise<Metadata> {
  const { tab } = await params

  if (tab === "giao-dien-doc") {
    return {
      title: t("library.meta.settingsReaderTitle"),
      robots: { index: false, follow: false },
    }
  }

  if (tab === "noi-dung") {
    return {
      title: t("library.meta.settingsMatureTitle"),
      robots: { index: false, follow: false },
    }
  }

  return {
    robots: { index: false, follow: false },
  }
}

async function SettingsTabContent({
  params,
}: {
  params: Promise<{ tab: string }>
}) {
  const { tab } = await params

  if (tab !== "giao-dien-doc" && tab !== "noi-dung") {
    notFound()
  }

  const actor = await requireMeActor(`/me/cai-dat/${tab}`)
  const settings = await getSettings(actor)

  return (
    <div className="space-y-6">
      <SettingsTabsNav />

      {tab === "giao-dien-doc" ? (
        <ReaderSettingsTab
          userId={actor.userId}
          initialReaderSettings={settings.reader}
        />
      ) : (
        <MatureSettingsTab initialShowMature={settings.showMature} />
      )}
    </div>
  )
}

export default function MeSettingsPage({
  params,
}: {
  params: Promise<{ tab: string }>
}) {
  return (
    <Suspense fallback={<MeSettingsSkeleton />}>
      <SettingsTabContent params={params} />
    </Suspense>
  )
}
