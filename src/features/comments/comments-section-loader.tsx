import { CommentSkeleton } from "@/components/common/skeletons"
import { Skeleton } from "@/components/ui/skeleton"
import { CommentsLazyMount } from "@/features/comments/comments-lazy-mount"
import { getActor } from "@/server/auth/get-actor"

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
      <div className="space-y-3">
        <CommentSkeleton />
        <CommentSkeleton />
        <CommentSkeleton />
      </div>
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
    <CommentsLazyMount
      key={`${novelId}:${chapterId ?? "novel"}`}
      novelId={novelId}
      chapterId={chapterId}
      isAuthenticated={actor !== null}
      returnTo={returnTo}
    />
  )
}
