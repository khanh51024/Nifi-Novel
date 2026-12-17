import { Skeleton } from "@/components/ui/skeleton"
import {
  RatingsListSkeleton,
  RatingsSection,
} from "@/features/ratings/ratings-section"
import { getActor } from "@/server/auth/get-actor"
import { getCurrentAccount } from "@/server/services/account"

export function RatingsSectionSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={
        className ??
        "space-y-5 rounded-xl border border-border bg-card p-5"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-9 w-40" />
      </div>
      <Skeleton className="h-32 w-full rounded-xl" />
      <RatingsListSkeleton />
    </div>
  )
}

export interface RatingsSectionLoaderProps {
  novelSlug: string
  novelUploaderUsername: string | null
  ratingAvg: number | null
  ratingCount: number
  returnTo: string
}

/**
 * Server Component placed inside a `<Suspense>` boundary so reading the session
 * cookie never blocks or un-caches the surrounding public novel shell.
 */
export async function RatingsSectionLoader({
  novelSlug,
  novelUploaderUsername,
  ratingAvg,
  ratingCount,
  returnTo,
}: RatingsSectionLoaderProps) {
  const actor = await getActor()
  let isNovelAuthor = false

  if (actor && novelUploaderUsername) {
    try {
      const account = await getCurrentAccount(actor)
      isNovelAuthor = account.profile.username === novelUploaderUsername
    } catch {
      isNovelAuthor = false
    }
  }

  return (
    <RatingsSection
      key={novelSlug}
      novelSlug={novelSlug}
      ratingAvg={ratingAvg}
      ratingCount={ratingCount}
      isAuthenticated={actor !== null}
      isNovelAuthor={isNovelAuthor}
      returnTo={returnTo}
    />
  )
}
