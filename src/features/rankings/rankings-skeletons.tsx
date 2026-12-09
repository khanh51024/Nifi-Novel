import { Skeleton } from "@/components/ui/skeleton"
import { CatalogGridSkeleton } from "@/features/catalog/catalog-skeletons"

export function RankingsContentSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-9 w-full motion-reduce:animate-none sm:hidden" />
        <div className="hidden flex-wrap gap-2 border-b border-border pb-3 sm:flex">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton
              key={index}
              className="h-9 w-28 rounded-lg motion-reduce:animate-none"
            />
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Skeleton className="h-4 w-72 max-w-full motion-reduce:animate-none" />
        <Skeleton className="h-4 w-56 max-w-full motion-reduce:animate-none" />
      </div>

      <CatalogGridSkeleton count={6} />
    </div>
  )
}

export function RankingsPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <div aria-hidden="true" className="space-y-2">
        <Skeleton className="h-8 w-52 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-96 max-w-full motion-reduce:animate-none" />
      </div>

      <RankingsContentSkeleton />
    </div>
  )
}
