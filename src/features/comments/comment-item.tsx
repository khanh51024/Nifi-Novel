"use client"

import * as React from "react"
import {
  CopyIcon,
  EyeIcon,
  FlagIcon,
  MessageSquareReplyIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { InlineAlert } from "@/components/common/inline-alert"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import {
  formatDate,
  formatNumber,
  formatRelativeTime,
  t,
} from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { AppealDialog } from "@/features/comments/appeal-dialog"
import { CommentText } from "@/features/comments/comment-text"
import {
  deleteComment,
  editComment,
  type ReactionMutationResult,
} from "@/features/comments/comments-api"
import { ReactionBar } from "@/features/comments/reaction-bar"
import { StickerImage } from "@/features/comments/sticker-image"
import { CommunityApiError } from "@/features/reports/problem"
import { ReportDialog } from "@/features/reports/report-dialog"
import type { Comment } from "@/lib/contracts/community"
import {
  commentEditInputSchema,
  sanitizeCommentText,
} from "@/lib/schemas/community"

const MAX_COMMENT_LENGTH = 2000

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

export interface CommentItemProps {
  comment: Comment
  isAuthenticated: boolean
  returnTo: string
  isHighlighted?: boolean
  isReply?: boolean
  onStartReply?: () => void
  onCommentUpdated: (updated: Comment) => void
  onCommentDeleted: (commentId: string) => void
  onReactionUpdated: (
    commentId: string,
    result: ReactionMutationResult
  ) => void
  children?: React.ReactNode
}

export function CommentItem({
  comment,
  isAuthenticated,
  returnTo,
  isHighlighted = false,
  isReply = false,
  onStartReply,
  onCommentUpdated,
  onCommentDeleted,
  onReactionUpdated,
  children,
}: CommentItemProps) {
  const editTextareaId = React.useId()
  const editCounterId = React.useId()
  const menuTriggerRef = React.useRef<HTMLButtonElement>(null)
  const appealTriggerRef = React.useRef<HTMLButtonElement>(null)
  const openingOverlayFromMenuRef = React.useRef(false)

  const [spoilerRevealed, setSpoilerRevealed] = React.useState(false)
  const [isEditing, setIsEditing] = React.useState(false)
  const [editBody, setEditBody] = React.useState(comment.body ?? "")
  const [editError, setEditError] = React.useState<string | null>(null)
  const [isSavingEdit, setIsSavingEdit] = React.useState(false)

  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [reportOpen, setReportOpen] = React.useState(false)
  const [appealOpen, setAppealOpen] = React.useState(false)
  const [appealedLocally, setAppealedLocally] = React.useState(false)

  const [expiredDeadline, setExpiredDeadline] = React.useState<string | null>(null)

  React.useEffect(() => {
    const deadline = comment.editableUntil
    if (!deadline) return
    const deadlineMs = Date.parse(deadline)
    if (!Number.isFinite(deadlineMs)) {
      const timer = window.setTimeout(() => setExpiredDeadline(deadline), 0)
      return () => window.clearTimeout(timer)
    }
    const remainingMs = deadlineMs - Date.now()
    const timer = window.setTimeout(
      () => setExpiredDeadline(deadline),
      Math.max(0, remainingMs + 50)
    )
    return () => window.clearTimeout(timer)
  }, [comment.editableUntil])

  const editWindowExpired =
    !comment.editableUntil || expiredDeadline === comment.editableUntil

  if (comment.isDeleted) {
    return (
      <article
        id={`comment-${comment.id}`}
        aria-label={t("comments.deletedPlaceholder")}
        className={cn(
          "scroll-mt-20 space-y-3 rounded-xl border border-border/70 bg-muted/30 px-4 py-3",
          isReply && "rounded-lg py-2.5",
          isHighlighted && "ring-2 ring-primary"
        )}
      >
        <p className="text-sm italic text-muted-foreground">
          {t("comments.deletedPlaceholder")}
        </p>
        {children}
      </article>
    )
  }

  const isOptimistic = comment.id.startsWith("optimistic-")
  const authorName =
    comment.author?.displayName ?? t("comments.anonymousAuthor")
  const canEdit =
    !isOptimistic &&
    comment.isMine &&
    !editWindowExpired &&
    comment.moderationStatus !== "rejected"
  const canDelete = !isOptimistic && comment.canDelete
  const canAppeal =
    !isOptimistic &&
    comment.canAppeal &&
    comment.appealQueueId !== null &&
    !appealedLocally
  const isApproved = comment.moderationStatus === "approved"
  const showModerationNotice =
    !isOptimistic &&
    comment.isMine &&
    (comment.moderationStatus === "pending" ||
      comment.moderationStatus === "rejected" ||
      comment.moderationStatus === "flagged")

  const editCharCount = [...sanitizeCommentText(editBody)].length
  const editRemaining = Math.max(0, MAX_COMMENT_LENGTH - editCharCount)
  const isEditOverLimit = editCharCount > MAX_COMMENT_LENGTH

  const handleSaveEdit = async () => {
    if (isSavingEdit) return
    const sanitized = sanitizeCommentText(editBody)
    const length = [...sanitized].length
    if (length === 0) {
      setEditError(t("comments.validation.editRequired"))
      return
    }
    if (length > MAX_COMMENT_LENGTH) {
      setEditError(t("comments.validation.tooLong"))
      return
    }

    const parsed = commentEditInputSchema.safeParse({ body: sanitized })
    if (!parsed.success) {
      setEditError(t("comments.validation.editRequired"))
      return
    }

    setEditError(null)
    setIsSavingEdit(true)

    try {
      const updated = await editComment(comment.id, parsed.data)
      onCommentUpdated(updated)
      setIsEditing(false)
      if (updated.moderationStatus === "pending") {
        notify.info(t("comments.pendingToast"))
      } else {
        notify.success(t("comments.editedToast"))
      }
    } catch (error) {
      if (error instanceof CommunityApiError) {
        setEditError(error.message)
        if (
          error.problem.code === "RATE_LIMITED" ||
          error.problem.code === "MAINTENANCE"
        ) {
          notify.fromProblem(error.problem)
        }
      } else {
        const fallback = t("comments.errors.edit")
        setEditError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (isDeleting) return
    setIsDeleting(true)
    try {
      await deleteComment(comment.id)
      onCommentDeleted(comment.id)
      setDeleteOpen(false)
      notify.success(t("comments.deletedToast"))
    } catch (error) {
      if (error instanceof CommunityApiError) {
        notify.error(error.message, { id: error.problem.code })
      } else {
        notify.error(t("comments.errors.delete"))
      }
    } finally {
      setIsDeleting(false)
    }
  }

  const handleCopyLink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}#comment-${comment.id}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      notify.success(t("comments.copyLinkSuccess"))
    } catch {
      notify.error(t("comments.copyLinkError"))
    }
  }

  const hasContentBody =
    comment.body !== null || comment.gif !== null || comment.sticker !== null
  const shouldBlurSpoiler = comment.isSpoiler && !spoilerRevealed && !isEditing

  return (
    <article
      id={`comment-${comment.id}`}
      aria-label={t("comments.articleAria", { author: authorName })}
      className={cn(
        "scroll-mt-20 space-y-3 rounded-xl border border-border bg-card p-3.5 transition-shadow sm:p-4",
        isReply && "rounded-lg bg-background/60 p-3",
        isOptimistic && "opacity-75",
        isHighlighted && "ring-2 ring-primary shadow-sm"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar size={isReply ? "sm" : "default"}>
            {comment.author?.avatarUrl ? (
              <AvatarImage src={comment.author.avatarUrl} alt={authorName} />
            ) : null}
            <AvatarFallback>{getInitials(authorName)}</AvatarFallback>
          </Avatar>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-foreground">
                {authorName}
              </span>
              {comment.isMine ? (
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                  {t("comments.mineBadge")}
                </Badge>
              ) : null}
              {comment.moderationStatus === "pending" ? (
                <Badge
                  variant="outline"
                  className="h-5 border-warning-border bg-warning-bg px-2 text-[11px] text-warning-text"
                >
                  {t("comments.pendingBadge")}
                </Badge>
              ) : null}
              {isOptimistic ? (
                <span className="text-xs text-muted-foreground">
                  {t("comments.sendingLabel")}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <time
                dateTime={comment.createdAt}
                title={formatFullDateTime(comment.createdAt)}
              >
                {formatRelativeTime(comment.createdAt)}
              </time>
              {comment.editedAt ? (
                <span title={formatFullDateTime(comment.editedAt)}>
                  · {t("comments.editedTag")}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {!isOptimistic ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={menuTriggerRef}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("comments.actions.menuAria")}
                className="min-h-8 min-w-8 shrink-0 text-muted-foreground"
              >
                <MoreHorizontalIcon aria-hidden="true" className="size-4" />
              </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(event) => {
                if (openingOverlayFromMenuRef.current) {
                  openingOverlayFromMenuRef.current = false
                  event.preventDefault()
                }
              }}
              className="w-48"
            >
              {canEdit ? (
                <DropdownMenuItem
                  onSelect={() => {
                    openingOverlayFromMenuRef.current = true
                    setEditBody(comment.body ?? "")
                    setEditError(null)
                    setIsEditing(true)
                  }}
                >
                  <PencilIcon aria-hidden="true" />
                  <span>{t("common.actions.edit")}</span>
                </DropdownMenuItem>
              ) : null}

              <DropdownMenuItem onSelect={() => void handleCopyLink()}>
                <CopyIcon aria-hidden="true" />
                <span>{t("comments.actions.copyLink")}</span>
              </DropdownMenuItem>

              {!comment.isMine ? (
                <DropdownMenuItem
                  onSelect={() => {
                    openingOverlayFromMenuRef.current = true
                    setReportOpen(true)
                  }}
                >
                  <FlagIcon aria-hidden="true" />
                  <span>{t("comments.actions.report")}</span>
                </DropdownMenuItem>
              ) : null}

              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => {
                      openingOverlayFromMenuRef.current = true
                      setDeleteOpen(true)
                    }}
                  >
                    <Trash2Icon aria-hidden="true" />
                    <span>{t("common.actions.delete")}</span>
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {comment.moderationStatus === "pending" ? (
        <p className="text-xs text-muted-foreground">
          {t("comments.pendingOwnNote")}
        </p>
      ) : null}

      {comment.moderationStatus === "rejected" ||
      comment.moderationStatus === "flagged" ? (
        <InlineAlert
          variant={comment.moderationStatus === "rejected" ? "error" : "warning"}
          description={
            comment.moderationStatus === "rejected"
              ? t("comments.hiddenRejectedNotice", {
                  reason:
                    comment.hiddenReason ?? t("comments.hiddenDefaultReason"),
                })
              : comment.hiddenReason
                ? t("comments.hiddenFlaggedWithReason", {
                    reason: comment.hiddenReason,
                  })
                : t("comments.hiddenFlaggedNotice")
          }
          action={
            canAppeal ? (
              <Button
                ref={appealTriggerRef}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setAppealOpen(true)}
              >
                {t("comments.appeal.button")}
              </Button>
            ) : appealedLocally ? (
              <span className="text-xs font-medium">
                {t("comments.appeal.submittedLabel")}
              </span>
            ) : undefined
          }
        />
      ) : null}

      {showModerationNotice ? (
        <div data-slot="comment-moderation-notice">
          <ModerationNotice
            targetType="comment"
            targetId={comment.id}
            size="xs"
            onEdit={
              canEdit
                ? () => {
                    setEditBody(comment.body ?? "")
                    setEditError(null)
                    setIsEditing(true)
                  }
                : undefined
            }
          />
        </div>
      ) : null}

      {isEditing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void handleSaveEdit()
          }}
          className="space-y-2.5"
          noValidate
        >
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={editTextareaId} className="text-xs font-medium">
              {t("comments.editLabel")}
            </Label>
            <span
              id={editCounterId}
              aria-live="polite"
              className={cn(
                "text-xs tabular-nums",
                isEditOverLimit
                  ? "font-medium text-destructive-text"
                  : "text-muted-foreground"
              )}
            >
              {t("common.form.charsRemaining", {
                remaining: formatNumber(editRemaining),
                max: formatNumber(MAX_COMMENT_LENGTH),
              })}
            </span>
          </div>

          <Textarea
            id={editTextareaId}
            value={editBody}
            onChange={(event) => {
              setEditBody(event.target.value)
              if (editError) setEditError(null)
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault()
                void handleSaveEdit()
              }
            }}
            rows={3}
            aria-invalid={Boolean(editError) || isEditOverLimit || undefined}
            aria-describedby={editCounterId}
            disabled={isSavingEdit}
            autoFocus
            className="min-h-20 max-h-60 bg-background"
          />

          {editError ? (
            <InlineAlert variant="error" description={editError} />
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSavingEdit}
              onClick={() => {
                setIsEditing(false)
                setEditError(null)
              }}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={isSavingEdit}
            >
              {t("common.actions.saveChanges")}
            </Button>
          </div>
        </form>
      ) : hasContentBody ? (
        <div className="space-y-2.5">
          {shouldBlurSpoiler ? (
            <div className="relative overflow-hidden rounded-lg border border-border bg-muted/40 p-3">
              <div
                aria-hidden="true"
                className="pointer-events-none select-none space-y-2 opacity-45 blur-md"
              >
                {comment.body ? <CommentText text={comment.body} /> : null}
                {comment.gif ? (
                  <div className="h-24 w-36 rounded-md bg-muted" />
                ) : null}
                {comment.sticker ? (
                  <div className="size-16 rounded-md bg-muted" />
                ) : null}
              </div>

              <div className="absolute inset-0 flex items-center justify-center bg-background/45 p-3 backdrop-blur-xs">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-expanded={false}
                  onClick={() => setSpoilerRevealed(true)}
                >
                  <EyeIcon aria-hidden="true" className="size-4" />
                  <span>{t("comments.revealSpoiler")}</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {comment.isSpoiler ? (
                <Badge
                  variant="outline"
                  className="h-5 border-warning-border bg-warning-bg px-2 text-[11px] text-warning-text"
                >
                  {t("comments.spoilerBadge")}
                </Badge>
              ) : null}

              {comment.body !== null ? <CommentText text={comment.body} /> : null}

              {comment.gif ? (
                <div className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY requires serving media*.giphy.com URLs unchanged. */}
                  <img
                    src={comment.gif.url}
                    alt={t("comments.gif.attachedAlt")}
                    width={comment.gif.width}
                    height={comment.gif.height}
                    loading="lazy"
                    decoding="async"
                    className="max-h-60 w-auto rounded-lg border border-border object-contain"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("comments.gif.poweredBy")}
                  </p>
                </div>
              ) : null}

              {comment.sticker ? (
                <div>
                  <StickerImage sticker={comment.sticker} size="lg" />
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {!isOptimistic && (isApproved || (!isReply && onStartReply)) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {isApproved ? (
            <ReactionBar
              commentId={comment.id}
              reactionCounts={comment.reactionCounts}
              reactionTotal={comment.reactionTotal}
              myReaction={comment.myReaction}
              isAuthenticated={isAuthenticated}
              onReactionUpdated={onReactionUpdated}
            />
          ) : (
            <span />
          )}

          {!isReply && isApproved && onStartReply ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onStartReply}
              className="min-h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <MessageSquareReplyIcon aria-hidden="true" className="size-3.5" />
              <span>{t("comments.replyButton")}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {children}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        destructive
        loading={isDeleting}
        title={t("comments.deleteConfirm.title")}
        description={
          comment.replyCount > 0
            ? t("comments.deleteConfirm.descWithReplies")
            : t("comments.deleteConfirm.descPermanent")
        }
        confirmLabel={t("comments.deleteConfirm.confirmLabel")}
        onConfirm={handleConfirmDelete}
      />

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        targetType="comment"
        targetId={comment.id}
        isAuthenticated={isAuthenticated}
        returnTo={returnTo}
        returnFocusToRef={menuTriggerRef}
      />

      {comment.appealQueueId ? (
        <AppealDialog
          open={appealOpen}
          onOpenChange={setAppealOpen}
          appealQueueId={comment.appealQueueId}
          returnFocusToRef={appealTriggerRef}
          onAppealed={() => setAppealedLocally(true)}
        />
      ) : null}
    </article>
  )
}
