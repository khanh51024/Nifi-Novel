import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

export default function TakedownRequestLoading() {
  return (
    <div
      aria-busy="true"
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-10"
    >
      <div className="space-y-3">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-5 w-full max-w-xl" />
      </div>

      <Card>
        <CardContent className="space-y-5 p-5 sm:p-7">
          <Skeleton className="h-14 w-full rounded-lg" />
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-36 w-full" />
          </div>
          <Skeleton className="h-16 w-full rounded-lg" />
          <div className="flex justify-end pt-2">
            <Skeleton className="h-10 w-48" />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
