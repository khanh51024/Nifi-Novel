import { Skeleton } from "@/components/ui/skeleton"

export function ChaptersManagerSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải danh sách chương"
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-8 w-24 rounded-full" />
        ))}
      </div>

      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    </div>
  )
}

export function ChapterEditorSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải trình soạn thảo chương"
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-56" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-36" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-16 w-full sm:col-span-2" />
        <Skeleton className="h-16 w-full" />
      </div>

      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  )
}
