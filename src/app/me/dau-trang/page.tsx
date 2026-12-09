import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { BookmarksList } from "@/features/library/bookmarks-list"
import { MeListSkeleton } from "@/features/library/me-skeletons"
import { requireMeActor } from "@/features/library/require-me-actor"
import { getBookmarks } from "@/server/services/library"

export const metadata: Metadata = {
  title: t("library.meta.bookmarksTitle"),
  robots: { index: false, follow: false },
}

async function BookmarksContent() {
  const actor = await requireMeActor("/me/dau-trang")
  const bookmarks = await getBookmarks(actor)
  return <BookmarksList initialBookmarks={bookmarks} />
}

export default function MeBookmarksPage() {
  return (
    <Suspense fallback={<MeListSkeleton />}>
      <BookmarksContent />
    </Suspense>
  )
}
