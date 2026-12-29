import { cn } from "cn"

import { Skeleton } from "@/components/ui/skeleton"

export function NovelCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex gap-3 rounded-xl border border-border bg-card p-3",
        className
      )}
    >
      <Skeleton className="h-28 w-20 shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
        <div className="space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-full" />
        </div>
        <div className="flex items-center gap-2 pt-2">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      </div>
    </div>
  )
}

export function ChapterSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("space-y-4", className)}>
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
      <div className="space-y-3 pt-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>
      <div className="space-y-3 pt-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-10/12" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  )
}

export function CommentSkeleton({
  className,
  animated = true,
}: {
  className?: string
  animated?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex items-start gap-3 rounded-lg border border-border bg-card p-3",
        className
      )}
    >
      <Skeleton animated={animated} className="size-9 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <Skeleton animated={animated} className="h-3.5 w-28" />
          <Skeleton animated={animated} className="h-3 w-16" />
        </div>
        <Skeleton animated={animated} className="h-4 w-full" />
        <Skeleton animated={animated} className="h-4 w-2/3" />
      </div>
    </div>
  )
}
