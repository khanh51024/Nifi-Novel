import "@/components/i18n/register-mod"

import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { ModForbiddenState } from "@/features/moderation/mod-guard"
import { ModQueueView } from "@/features/moderation/mod-queue-view"
import { ModListSkeleton } from "@/features/moderation/mod-skeletons"
import { requireModActor } from "@/features/moderation/require-mod-actor"

export const metadata: Metadata = {
  title: t("mod.meta.queueTitle"),
  robots: { index: false, follow: false },
}

async function ModQueuePageContent() {
  const access = await requireModActor("/mod")
  if (access.status === "forbidden") {
    return <ModForbiddenState />
  }
  return <ModQueueView />
}

export default function ModQueuePage() {
  return (
    <Suspense fallback={<ModListSkeleton />}>
      <ModQueuePageContent />
    </Suspense>
  )
}
