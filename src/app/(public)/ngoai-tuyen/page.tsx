import "@/components/i18n/register-offline"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { OfflineWorkspace } from "@/features/offline/offline-workspace"

export const metadata: Metadata = {
  title: t("offline.page.title"),
  description: t("offline.page.description"),
  robots: {
    index: false,
    follow: false,
  },
}

export default function OfflinePage() {
  return <OfflineWorkspace />
}
