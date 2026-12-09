import { NovelCardSkeleton } from "@/components/common/skeletons"
import { Skeleton } from "@/components/ui/skeleton"

export function MeListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      <div className="space-y-3">
        {Array.from({ length: count }, (_, idx) => (
          <div
            key={idx}
            aria-hidden="true"
            className="flex gap-3 rounded-xl border border-border bg-card p-4"
          >
            <Skeleton className="h-24 w-16 shrink-0 rounded-md" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-2 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function MeFavoritesSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Array.from({ length: count }, (_, idx) => (
          <NovelCardSkeleton key={idx} />
        ))}
      </div>
    </div>
  )
}

export function MeSettingsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </div>
  )
}
