"use client"

import * as React from "react"
import { PencilIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { InlineAlert } from "@/components/common/inline-alert"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { StatusBadge } from "@/components/common/status-badge"
import { formatDate, formatRelativeTime, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { RatingForm } from "@/features/ratings/rating-form"
import { deleteRating } from "@/features/ratings/ratings-api"
import { StarRatingDisplay } from "@/features/ratings/star-rating"
import { CommunityApiError } from "@/features/reports/problem"
import type { Rating } from "@/lib/contracts/rating"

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

export interface MyRatingCardProps {
  novelSlug: string
  returnTo: string
  rating: Rating
  onUpdated: (rating: Rating) => void
  onDeleted: () => void
}

export function MyRatingCard({
  novelSlug,
  returnTo,
  rating,
  onUpdated,
  onDeleted,
}: MyRatingCardProps) {
  const [isEditing, setIsEditing] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)
  const [deleteRateLimited, setDeleteRateLimited] = React.useState(false)

  const runDelete = React.useCallback(async () => {
    if (isDeleting) return
    setDeleteError(null)
    setDeleteRateLimited(false)
    setIsDeleting(true)

    try {
      await deleteRating(novelSlug)
      setDeleteOpen(false)
      notify.success(t("ratings.toasts.deleted"))
      onDeleted()
    } catch (error) {
      setDeleteOpen(false)
      if (error instanceof CommunityApiError) {
        setDeleteError(error.message)
        setDeleteRateLimited(
          error.problem.status === 429 || error.problem.code === "RATE_LIMITED"
        )
        notify.error(error.message, {
          id: error.problem.code,
          requestId:
            error.problem.code === "INTERNAL"
              ? undefined
              : error.problem.requestId,
        })
      } else {
        const fallback = t("ratings.errors.delete")
        setDeleteError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsDeleting(false)
    }
  }, [isDeleting, novelSlug, onDeleted])

  if (isEditing) {
    return (
      <RatingForm
        novelSlug={novelSlug}
        returnTo={returnTo}
        mode="edit"
        initialRating={rating}
        onSaved={(saved) => {
          setIsEditing(false)
          setDeleteError(null)
          onUpdated(saved)
        }}
        onCancel={() => setIsEditing(false)}
      />
    )
  }

  const isPendingReview =
    rating.moderationStatus === "pending" ||
    rating.moderationStatus === "flagged"
  const isRejected = rating.moderationStatus === "rejected"
  const showModerationNotice =
    rating.isMine &&
    (rating.moderationStatus === "pending" ||
      rating.moderationStatus === "rejected" ||
      rating.moderationStatus === "flagged")
  const isEdited = rating.updatedAt !== rating.createdAt

  return (
    <div
      data-testid="my-rating-card"
      className="space-y-3 rounded-xl border border-primary/30 bg-background/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            {t("ratings.myRating.heading")}
          </h3>
          {isPendingReview ? <StatusBadge status="pending" /> : null}
          {isRejected ? <StatusBadge status="rejected" /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDeleteError(null)
              setIsEditing(true)
            }}
          >
            <PencilIcon aria-hidden="true" className="size-3.5" />
            <span>{t("ratings.myRating.editButton")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2Icon aria-hidden="true" className="size-3.5" />
            <span>{t("ratings.myRating.deleteButton")}</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <StarRatingDisplay score={rating.score} size="md" />
        <time
          dateTime={rating.updatedAt}
          title={formatFullDateTime(rating.updatedAt)}
        >
          {formatRelativeTime(rating.updatedAt)}
        </time>
        {isEdited ? <span>{t("ratings.editedMarker")}</span> : null}
      </div>

      {isPendingReview ? (
        <InlineAlert
          variant="warning"
          title={t("ratings.status.pendingTitle")}
          description={t("ratings.status.pendingDesc")}
        />
      ) : null}

      {isRejected ? (
        <InlineAlert
          variant="error"
          title={t("ratings.status.rejectedTitle")}
          description={t("ratings.status.rejectedDesc")}
        />
      ) : null}

      {showModerationNotice ? (
        <div data-slot="rating-moderation-notice">
          <ModerationNotice
            targetType="rating"
            targetId={rating.id}
            size="xs"
            onEdit={() => {
              setDeleteError(null)
              setIsEditing(true)
            }}
          />
        </div>
      ) : null}

      {deleteError ? (
        <InlineAlert
          variant="error"
          description={deleteError}
          action={
            deleteRateLimited ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDeleting}
                onClick={() => {
                  void runDelete()
                }}
              >
                <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("common.actions.retry")}</span>
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {rating.review ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/95">
          {rating.review}
        </p>
      ) : (
        <p className="text-sm italic text-muted-foreground">
          {t("ratings.noReviewText")}
        </p>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("ratings.deleteDialog.title")}
        description={t("ratings.deleteDialog.description")}
        confirmLabel={t("ratings.deleteDialog.confirm")}
        destructive
        loading={isDeleting}
        onConfirm={runDelete}
      />
    </div>
  )
}
