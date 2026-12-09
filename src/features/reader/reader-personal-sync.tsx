import { ReaderPersonalBridge } from "@/features/reader/reader-personal-bridge"
import { getActor } from "@/server/auth/get-actor"
import { getBookmarks, getHistory, getSettings } from "@/server/services/library"

export interface ReaderPersonalSyncProps {
  novelId: string
  chapterId: string
}

export async function ReaderPersonalSync({
  novelId,
  chapterId,
}: ReaderPersonalSyncProps) {
  const actor = await getActor()
  if (!actor) {
    return (
      <ReaderPersonalBridge
        chapterKey={chapterId}
        isAuthenticated={false}
        userId={null}
        serverSettings={null}
        bookmarks={[]}
        serverParagraphIndex={null}
      />
    )
  }

  // TODO(P2-02): đổi getHistory(limit 50) sang library.getNovelProgress(actor, novelId) khi P2-02 merge.
  const [settings, bookmarks, historyPage] = await Promise.all([
    getSettings(actor),
    getBookmarks(actor, { novelId }),
    getHistory(actor, { limit: 50 }),
  ])

  const chapterBookmarks = bookmarks.filter(
    (item) => item.chapterId === chapterId
  )
  const novelHistory = historyPage.items.find(
    (item) => item.novelId === novelId && item.chapterId === chapterId
  )

  return (
    <ReaderPersonalBridge
      chapterKey={chapterId}
      isAuthenticated
      userId={actor.userId}
      serverSettings={settings.reader}
      bookmarks={chapterBookmarks}
      serverParagraphIndex={novelHistory?.paragraphIndex ?? null}
    />
  )
}
