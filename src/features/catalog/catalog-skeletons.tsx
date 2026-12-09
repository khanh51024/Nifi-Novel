import { NovelCardSkeleton } from "@/components/common/skeletons"
import { Skeleton } from "@/components/ui/skeleton"

export function CatalogGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: count }, (_, index) => (
        <NovelCardSkeleton key={index} />
      ))}
    </div>
  )
}

export function HomeSectionSkeleton({ count = 6 }: { count?: number }) {
  return (
    <section aria-hidden="true" className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-8 w-24" />
      </div>
      <CatalogGridSkeleton count={count} />
    </section>
  )
}

export function HomePageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8">
      <div aria-hidden="true" className="space-y-4 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <Skeleton className="h-6 w-40 rounded-full" />
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-5 w-2/3" />
        <div className="flex flex-wrap gap-2 pt-2">
          <Skeleton className="h-10 w-44" />
          <Skeleton className="h-10 w-36" />
        </div>
      </div>

      <HomeSectionSkeleton count={3} />
      <HomeSectionSkeleton count={6} />
      <HomeSectionSkeleton count={6} />
    </div>
  )
}

export function SearchPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <div aria-hidden="true" className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div aria-hidden="true" className="space-y-4 rounded-xl border border-border bg-card/60 p-4">
        <div className="flex flex-col gap-3 md:flex-row">
          <Skeleton className="h-9 flex-1" />
          <Skeleton className="h-9 w-48" />
        </div>
        <div className="hidden grid-cols-4 gap-3 md:grid">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      </div>
      <CatalogGridSkeleton count={6} />
    </div>
  )
}

export function GenrePageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <div aria-hidden="true" className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div aria-hidden="true" className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }, (_, idx) => (
          <Skeleton key={idx} className="h-8 w-24 rounded-full" />
        ))}
      </div>
      <CatalogGridSkeleton count={6} />
    </div>
  )
}
