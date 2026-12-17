import { getActor } from "@/server/auth/get-actor"
import {
  CommentsListSkeleton,
  CommentsSection,
} from "@/features/comments/comments-section"
import { Skeleton } from "@/components/ui/skeleton"

export function CommentsSectionSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={
        className ??
        "space-y-4 rounded-xl border border-border bg-card p-5"
      }
    >
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <CommentsListSkeleton />
    </div>
  )
}

export interface CommentsSectionLoaderProps {
  novelId: string
  chapterId?: string | null
  returnTo: string
}

/**
 * Server Component placed inside a `<Suspense>` boundary so checking the session
 * cookie never forces the surrounding public novel/chapter shell to become uncached.
 */
export async function CommentsSectionLoader({
  novelId,
  chapterId = null,
  returnTo,
}: CommentsSectionLoaderProps) {
  const actor = await getActor()

  return (
    <CommentsSection
      key={`${novelId}:${chapterId ?? "novel"}`}
      novelId={novelId}
      chapterId={chapterId}
      isAuthenticated={actor !== null}
      returnTo={returnTo}
    />
  )
}
