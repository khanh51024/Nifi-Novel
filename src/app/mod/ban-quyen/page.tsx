import "@/components/i18n/register-mod"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { ModForbiddenState } from "@/features/moderation/mod-guard"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import { ModTakedownView } from "@/features/moderation/mod-takedown-view"
import { requireModActor } from "@/features/moderation/require-mod-actor"

export const metadata: Metadata = {
  title: t("mod.meta.takedownTitle"),
  robots: { index: false, follow: false },
}

async function ModTakedownPageContent() {
  const access = await requireModActor("/mod/ban-quyen")
  if (access.status === "forbidden") {
    return <ModForbiddenState />
  }
  return <ModTakedownView />
}

export default function ModTakedownPage() {
  return (
    <Suspense fallback={<ModListSkeleton />}>
      <ModTakedownPageContent />
    </Suspense>
  )
}
