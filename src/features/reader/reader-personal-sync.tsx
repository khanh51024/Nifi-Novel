import { ReaderPersonalBridge } from "@/features/reader/reader-personal-bridge"
import { getActor } from "@/server/auth/get-actor"
import {
  getBookmarks,
  getNovelProgress,
  getSettings,
} from "@/server/services/library"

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

  const [settings, bookmarks, progress] = await Promise.all([
    getSettings(actor),
    getBookmarks(actor, { novelId }),
    getNovelProgress(actor, novelId),
  ])

  const chapterBookmarks = bookmarks.filter(
    (item) => item.chapterId === chapterId
  )
  const novelHistory = progress?.chapterId === chapterId ? progress : null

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
