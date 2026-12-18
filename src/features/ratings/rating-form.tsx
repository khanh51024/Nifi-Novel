"use client"

import * as React from "react"
import Link from "next/link"
import { AlertCircleIcon, LogInIcon, RefreshCwIcon } from "lucide-react"
import { cn } from "cn"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { saveRating } from "@/features/ratings/ratings-api"
import { StarRatingRadio } from "@/features/ratings/star-rating"
import { CommunityApiError } from "@/features/reports/problem"
import type { Rating } from "@/lib/contracts/rating"
import { sanitizeCommentText } from "@/lib/schemas/community"
import { ratingInputSchema } from "@/lib/schemas/rating"

const MAX_REVIEW_LENGTH = 1000

export interface RatingFormProps {
  novelSlug: string
  returnTo: string
  mode: "create" | "edit"
  initialRating?: Rating | null
  onSaved: (rating: Rating) => void
  onCancel?: () => void
}

export function RatingForm({
  novelSlug,
  returnTo,
  mode,
  initialRating = null,
  onSaved,
  onCancel,
}: RatingFormProps) {
  const scoreLegendId = React.useId()
  const scoreErrorId = React.useId()
  const firstStarRef = React.useRef<HTMLButtonElement>(null)
  const reviewRef = React.useRef<HTMLTextAreaElement>(null)
  const pendingFocusRef = React.useRef<"review" | null>(null)

  const [score, setScore] = React.useState<number | null>(
    initialRating?.score ?? null
  )
  const [review, setReview] = React.useState<string>(
    initialRating?.review ?? ""
  )
  const [scoreError, setScoreError] = React.useState<string | null>(null)
  const [reviewError, setReviewError] = React.useState<string | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isRateLimited, setIsRateLimited] = React.useState(false)
  const [isUnauthenticated, setIsUnauthenticated] = React.useState(false)
  const [isPending, setIsPending] = React.useState(false)

  React.useEffect(() => {
    if (!isPending && pendingFocusRef.current === "review") {
      pendingFocusRef.current = null
      reviewRef.current?.focus()
    }
  }, [isPending])

  const sanitizedReview = sanitizeCommentText(review)
  const charCount = [...sanitizedReview].length
  const isOverLimit = charCount > MAX_REVIEW_LENGTH
  const signInHref = `/dang-nhap?next=${encodeURIComponent(returnTo)}`

  const submitCurrent = React.useCallback(async () => {
    if (isPending) return

    let hasClientError = false
    if (score === null || score < 1 || score > 5) {
      setScoreError(t("ratings.validation.scoreRequired"))
      hasClientError = true
    } else {
      setScoreError(null)
    }

    if (isOverLimit) {
      setReviewError(t("ratings.validation.reviewTooLong"))
      hasClientError = true
    } else {
      setReviewError(null)
    }

    if (hasClientError) {
      if (score === null) {
        firstStarRef.current?.focus()
      } else if (isOverLimit) {
        reviewRef.current?.focus()
      }
      return
    }

    const parsed = ratingInputSchema.safeParse({
      score,
      review: sanitizedReview.length > 0 ? sanitizedReview : null,
    })

    if (!parsed.success) {
      setReviewError(t("errors.VALIDATION_FAILED"))
      reviewRef.current?.focus()
      return
    }

    setSubmitError(null)
    setIsRateLimited(false)
    setIsUnauthenticated(false)
    setIsPending(true)

    try {
      const saved = await saveRating(novelSlug, parsed.data)
      if (saved.moderationStatus === "pending") {
        notify.info(t("ratings.toasts.savedPending"))
      } else if (mode === "edit") {
        notify.success(t("ratings.toasts.updated"))
      } else {
        notify.success(t("ratings.toasts.created"))
      }
      onSaved(saved)
    } catch (error) {
      if (error instanceof CommunityApiError) {
        const { status, code } = error.problem
        if (
          status === 422 ||
          status === 400 ||
          code === "CONTENT_BLOCKED" ||
          code === "VALIDATION_FAILED"
        ) {
          setReviewError(error.message)
          pendingFocusRef.current = "review"
        } else {
          setSubmitError(error.message)
          setIsRateLimited(status === 429 || code === "RATE_LIMITED")
          setIsUnauthenticated(status === 401 || code === "UNAUTHENTICATED")
          notify.error(error.message, {
            id: code,
            requestId:
              code === "INTERNAL" ? undefined : error.problem.requestId,
          })
        }
      } else {
        const fallback = t("ratings.errors.save")
        setSubmitError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsPending(false)
    }
  }, [isOverLimit, isPending, mode, novelSlug, onSaved, sanitizedReview, score])

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitCurrent()
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-xl border border-border bg-background/60 p-4"
    >
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">
          {mode === "edit"
            ? t("ratings.form.editHeading")
            : t("ratings.form.createHeading")}
        </h3>
        {mode === "edit" &&
        initialRating &&
        initialRating.moderationStatus !== "approved" ? (
          <p className="text-xs text-muted-foreground">
            {t("ratings.form.resubmitModerationNote")}
          </p>
        ) : null}
      </div>

      {submitError ? (
        <InlineAlert
          variant="error"
          description={submitError}
          action={
            isRateLimited ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => {
                  void submitCurrent()
                }}
              >
                <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("common.actions.retry")}</span>
              </Button>
            ) : isUnauthenticated ? (
              <Button asChild size="sm" variant="outline">
                <Link href={signInHref}>
                  <LogInIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("ratings.guestSignInCta")}</span>
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <fieldset
        aria-labelledby={scoreLegendId}
        aria-describedby={scoreError ? scoreErrorId : undefined}
        className="space-y-2"
      >
        <legend
          id={scoreLegendId}
          className="text-sm font-medium text-foreground"
        >
          <span>{t("ratings.form.scoreLabel")}</span>{" "}
          <span className="font-normal text-muted-foreground">
            {t("common.form.requiredMark")}
          </span>
        </legend>

        <StarRatingRadio
          value={score}
          onChange={(nextScore) => {
            setScore(nextScore)
            if (scoreError) setScoreError(null)
            if (submitError) setSubmitError(null)
          }}
          disabled={isPending}
          invalid={Boolean(scoreError)}
          labelledBy={scoreLegendId}
          describedBy={scoreError ? scoreErrorId : undefined}
          firstOptionRef={firstStarRef}
        />

        {scoreError ? (
          <p
            id={scoreErrorId}
            role="alert"
            className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
          >
            <AlertCircleIcon
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0"
            />
            <span>{scoreError}</span>
          </p>
        ) : null}
      </fieldset>

      <div className="space-y-1.5">
        <FormField
          label={t("ratings.form.reviewLabel")}
          requirementHint="optional"
          hint={t("ratings.form.reviewHint")}
          error={reviewError ?? undefined}
        >
          <Textarea
            ref={reviewRef}
            value={review}
            onChange={(event) => {
              setReview(event.target.value)
              if (reviewError) setReviewError(null)
              if (submitError) setSubmitError(null)
            }}
            placeholder={t("ratings.form.reviewPlaceholder")}
            rows={3}
            maxLength={1050}
            disabled={isPending}
          />
        </FormField>

        <div className="flex justify-end">
          <p
            aria-live="polite"
            className={cn(
              "text-xs tabular-nums",
              isOverLimit
                ? "font-medium text-destructive-text"
                : "text-muted-foreground"
            )}
          >
            {t("ratings.form.charCounter", {
              count: formatNumber(charCount),
              max: formatNumber(MAX_REVIEW_LENGTH),
            })}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={onCancel}
          >
            {t("common.actions.cancel")}
          </Button>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={isPending}
          disabled={isOverLimit}
        >
          {mode === "edit"
            ? t("ratings.form.saveChanges")
            : t("ratings.form.submit")}
        </Button>
      </div>
    </form>
  )
}
