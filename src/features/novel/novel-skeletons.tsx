import { HomeSectionSkeleton } from "@/features/catalog/catalog-skeletons"
import { Skeleton } from "@/components/ui/skeleton"

export function NovelActionsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center gap-2.5">
      <Skeleton className="h-10 w-36 rounded-lg" />
      <Skeleton className="h-10 w-32 rounded-lg" />
    </div>
  )
}

export function NovelPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <Skeleton className="h-4 w-56" />

      <div
        aria-hidden="true"
        className="rounded-2xl border border-border bg-card p-5 sm:p-7"
      >
        <div className="flex flex-col gap-6 md:flex-row">
          <Skeleton className="mx-auto h-56 w-40 shrink-0 rounded-lg sm:h-68 sm:w-48 md:mx-0" />
          <div className="flex-1 space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <NovelActionsSkeleton />
          </div>
        </div>
      </div>

      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <HomeSectionSkeleton count={3} />
    </div>
  )
}
