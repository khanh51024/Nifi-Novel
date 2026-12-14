import { ReaderPersonalBridge } from "@/features/reader/reader-personal-bridge"
import { getActor } from "@/server/auth/get-actor"
import { getCurrentAccount } from "@/server/services/account"
import { getNovel } from "@/server/services/catalog"
import {
  getBookmarks,
  getNovelProgress,
  getSettings,
} from "@/server/services/library"

export interface ReaderPersonalSyncProps {
  novelId: string
  novelSlug: string
  chapterId: string
}

export async function ReaderPersonalSync({
  novelId,
  novelSlug,
  chapterId,
}: ReaderPersonalSyncProps) {
  const actor = await getActor()
  if (!actor) {
    return (
      <ReaderPersonalBridge
        chapterKey={chapterId}
        isAuthenticated={false}
        userId={null}
        canRetranslate={false}
        serverSettings={null}
        bookmarks={[]}
        serverParagraphIndex={null}
      />
    )
  }

  const isStaff =
    actor.roles.includes("moderator") || actor.roles.includes("admin")
  const checkAuthorOwnership = !isStaff && actor.roles.includes("author")

  const [settings, bookmarks, progress, ownerMatch] = await Promise.all([
    getSettings(actor),
    getBookmarks(actor, { novelId }),
    getNovelProgress(actor, novelId),
    checkAuthorOwnership
      ? Promise.all([
          getCurrentAccount(actor),
          getNovel(novelSlug, { includeMature: true }),
        ])
          .then(([account, novelResult]) => {
            if (novelResult.kind !== "ok" || !novelResult.novel.uploader) {
              return false
            }
            return (
              novelResult.novel.uploader.username === account.profile.username
            )
          })
          .catch(() => false)
      : Promise.resolve(false),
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
      canRetranslate={isStaff || ownerMatch}
      serverSettings={settings.reader}
      bookmarks={chapterBookmarks}
      serverParagraphIndex={novelHistory?.paragraphIndex ?? null}
    />
  )
}
