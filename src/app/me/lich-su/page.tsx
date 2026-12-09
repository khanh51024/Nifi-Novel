import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { HistoryList } from "@/features/library/history-list"
import { MeListSkeleton } from "@/features/library/me-skeletons"
import { requireMeActor } from "@/features/library/require-me-actor"
import { getHistory } from "@/server/services/library"

export const metadata: Metadata = {
  title: t("library.meta.historyTitle"),
  robots: { index: false, follow: false },
}

async function HistoryContent() {
  const actor = await requireMeActor("/me/lich-su")
  const initialPage = await getHistory(actor, { limit: 20 })
  return <HistoryList initialPage={initialPage} />
}

export default function MeHistoryPage() {
  return (
    <Suspense fallback={<MeListSkeleton />}>
      <HistoryContent />
    </Suspense>
  )
}
