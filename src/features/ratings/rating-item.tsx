"use client"

import * as React from "react"
import Link from "next/link"
import { FlagIcon } from "lucide-react"

import { formatDate, formatRelativeTime, t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { StarRatingDisplay } from "@/features/ratings/star-rating"
import { ReportDialog } from "@/features/reports"
import type { Rating } from "@/lib/contracts/rating"

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return [...parts[0]].slice(0, 2).join("").toUpperCase()
  return `${[...parts[0]][0] ?? ""}${[...parts[parts.length - 1]][0] ?? ""}`.toUpperCase()
}

function formatFullDateTime(iso: string): string {
  return formatDate(iso, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

export interface RatingItemProps {
  rating: Rating
  isAuthenticated: boolean
  returnTo: string
}

export function RatingItem({
  rating,
  isAuthenticated,
  returnTo,
}: RatingItemProps) {
  const reportTriggerRef = React.useRef<HTMLButtonElement>(null)
  const [reportOpen, setReportOpen] = React.useState(false)

  // Defense-in-depth: never display unapproved reviews to other readers.
  if (rating.moderationStatus !== "approved") {
    return null
  }

  const reviewerName = rating.user?.displayName ?? t("ratings.anonymousUser")
  const isEdited = rating.updatedAt !== rating.createdAt

  return (
    <article
      id={`rating-${rating.id}`}
      className="space-y-3 rounded-xl border border-border bg-background/50 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="size-9 shrink-0">
            {rating.user?.avatarUrl ? (
              <AvatarImage src={rating.user.avatarUrl} alt={reviewerName} />
            ) : null}
            <AvatarFallback>{getInitials(reviewerName)}</AvatarFallback>
          </Avatar>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {rating.user ? (
                <Link
                  href={`/u/${rating.user.username}`}
                  prefetch={false}
                  className="truncate text-sm font-semibold text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                >
                  {reviewerName}
                </Link>
              ) : (
                <span className="truncate text-sm font-semibold text-foreground">
                  {reviewerName}
                </span>
              )}

              <time
                dateTime={rating.updatedAt}
                title={formatFullDateTime(rating.updatedAt)}
                className="text-xs text-muted-foreground"
              >
                {formatRelativeTime(rating.updatedAt)}
              </time>

              {isEdited ? (
                <span className="text-xs text-muted-foreground">
                  {t("ratings.editedMarker")}
                </span>
              ) : null}
            </div>

            <StarRatingDisplay score={rating.score} size="sm" />
          </div>
        </div>

        {!rating.isMine ? (
          <Button
            ref={reportTriggerRef}
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("ratings.reportAria", { author: reviewerName })}
            onClick={() => setReportOpen(true)}
            className="h-8 shrink-0 px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <FlagIcon aria-hidden="true" className="size-3.5" />
            <span>{t("ratings.reportButton")}</span>
          </Button>
        ) : null}
      </div>

      {rating.review ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
          {rating.review}
        </p>
      ) : (
        <p className="text-sm italic text-muted-foreground">
          {t("ratings.noReviewText")}
        </p>
      )}

      {!rating.isMine ? (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetType="rating"
          targetId={rating.id}
          targetLabel={reviewerName}
          isAuthenticated={isAuthenticated}
          returnTo={returnTo}
          returnFocusToRef={reportTriggerRef}
        />
      ) : null}
    </article>
  )
}
