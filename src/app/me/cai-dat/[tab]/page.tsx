import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { t } from "@/components/i18n/t"
import { MatureSettingsTab } from "@/features/library/mature-settings-tab"
import { MeSettingsSkeleton } from "@/features/library/me-skeletons"
import { ReaderSettingsTab } from "@/features/library/reader-settings-tab"
import { requireMeActor } from "@/features/library/require-me-actor"
import { SettingsTabsNav } from "@/features/library/settings-tabs-nav"
import { VoiceSettingsTab } from "@/features/library/voice-settings-tab"
import { NotificationSettingsTab } from "@/features/notifications/notification-settings-tab"
import { getSettings } from "@/server/services/library"

export function generateStaticParams() {
  return [
    { tab: "giao-dien-doc" },
    { tab: "giong-doc" },
    { tab: "thong-bao" },
    { tab: "noi-dung" },
  ]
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

  if (tab === "giong-doc") {
    return {
      title: t("library.meta.settingsVoiceTitle"),
      robots: { index: false, follow: false },
    }
  }

  if (tab === "thong-bao") {
    return {
      title: t("library.meta.settingsNotifyTitle"),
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

  if (
    tab !== "giao-dien-doc" &&
    tab !== "giong-doc" &&
    tab !== "thong-bao" &&
    tab !== "noi-dung"
  ) {
    notFound()
  }

  const actor = await requireMeActor(`/me/cai-dat/${tab}`)
  const settings = await getSettings(actor)

  return (
    <div className="min-w-0 space-y-6">
      <SettingsTabsNav />

      {tab === "giao-dien-doc" ? (
        <ReaderSettingsTab
          userId={actor.userId}
          initialReaderSettings={settings.reader}
        />
      ) : tab === "giong-doc" ? (
        <VoiceSettingsTab
          userId={actor.userId}
          initialVoiceSettings={settings.voice}
        />
      ) : tab === "thong-bao" ? (
        <NotificationSettingsTab initialSettings={settings} />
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
