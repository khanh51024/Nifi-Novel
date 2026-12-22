import { ChapterSkeleton } from "@/components/common/skeletons"
import { Skeleton } from "@/components/ui/skeleton"

export function ReaderPageSkeleton() {
  return (
    <div className="mx-auto flex min-h-screen min-h-svh w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-3 border-b border-border pb-4"
      >
        <Skeleton className="h-8 w-36" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-8 w-8" />
        </div>
      </div>

      <ChapterSkeleton />
    </div>
  )
}
