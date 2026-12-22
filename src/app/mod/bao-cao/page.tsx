import "@/components/i18n/register-mod"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { ModForbiddenState } from "@/features/moderation/mod-guard"
import { ModReportsView } from "@/features/moderation/mod-reports-view"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import { requireModActor } from "@/features/moderation/require-mod-actor"

export const metadata: Metadata = {
  title: t("mod.meta.reportsTitle"),
  robots: { index: false, follow: false },
}

async function ModReportsPageContent() {
  const access = await requireModActor("/mod/bao-cao")
  if (access.status === "forbidden") {
    return <ModForbiddenState />
  }
  return <ModReportsView />
}

export default function ModReportsPage() {
  return (
    <Suspense fallback={<ModListSkeleton />}>
      <ModReportsPageContent />
    </Suspense>
  )
}
