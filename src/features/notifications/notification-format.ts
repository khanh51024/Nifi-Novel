import { formatNumber, t } from "@/components/i18n/t"
import type { TargetType } from "@/lib/contracts/community"
import type { Notification, NotificationType } from "@/lib/contracts/notifications"

const RELATIVE_TIME_FORMATTER = new Intl.RelativeTimeFormat("vi-VN", {
  numeric: "auto",
})

const FULL_DATETIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
})

export function formatFullNotificationDateTime(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return FULL_DATETIME_FORMATTER.format(new Date(ms))
}

export function formatRelativeNotificationTime(
  iso: string,
  nowMs: number = Date.now()
): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  const diffSeconds = Math.round((ms - nowMs) / 1000)
  const absSeconds = Math.abs(diffSeconds)

  if (absSeconds < 60) {
    return RELATIVE_TIME_FORMATTER.format(diffSeconds, "second")
  }
  const diffMinutes = Math.round(diffSeconds / 60)
  if (Math.abs(diffMinutes) < 60) {
    return RELATIVE_TIME_FORMATTER.format(diffMinutes, "minute")
  }
  const diffHours = Math.round(diffMinutes / 60)
  if (Math.abs(diffHours) < 24) {
    return RELATIVE_TIME_FORMATTER.format(diffHours, "hour")
  }
  const diffDays = Math.round(diffHours / 24)
  if (Math.abs(diffDays) < 30) {
    return RELATIVE_TIME_FORMATTER.format(diffDays, "day")
  }
  const diffMonths = Math.round(diffDays / 30)
  if (Math.abs(diffMonths) < 12) {
    return RELATIVE_TIME_FORMATTER.format(diffMonths, "month")
  }
  return RELATIVE_TIME_FORMATTER.format(Math.round(diffDays / 365), "year")
}

function capitalizeFirst(value: string): string {
  if (!value) return value
  return value.charAt(0).toLocaleUpperCase("vi-VN") + value.slice(1)
}

function getTargetLabel(targetType: TargetType, capitalize = false): string {
  const key = `reports.targets.${targetType}` as const
  const label = t(key)
  return capitalize ? capitalizeFirst(label) : label
}

export function getNotificationTypeLabel(type: NotificationType): string {
  return t(`notifications.types.${type}` as const)
}

export interface FormattedNotificationCopy {
  message: string
  detail: string | null
  appealQueueId: string | null
}

/**
 * Formats Vietnamese notification text purely from structured `type` + `data`.
 * Never displays raw comment bodies.
 */
export function formatNotificationCopy(
  notification: Notification
): FormattedNotificationCopy {
  const actorName =
    notification.actor?.displayName ?? t("notifications.defaultActor")
  const novelTitle = notification.novel?.title ?? null

  switch (notification.type) {
    case "new_chapter": {
      const novel = novelTitle ?? t("notifications.defaultNovel")
      const lastNumber = formatNumber(notification.data.lastNumber)
      if (notification.data.count > 1) {
        return {
          message: t("notifications.messages.newChapterGrouped", {
            novel,
            count: formatNumber(notification.data.count),
            lastNumber,
          }),
          detail: null,
          appealQueueId: null,
        }
      }
      return {
        message: t("notifications.messages.newChapterSingle", {
          novel,
          lastNumber,
        }),
        detail: null,
        appealQueueId: null,
      }
    }

    case "comment_reply": {
      return {
        message: novelTitle
          ? t("notifications.messages.commentReply", {
              actor: actorName,
              novel: novelTitle,
            })
          : t("notifications.messages.commentReplyNoNovel", {
              actor: actorName,
            }),
        detail: null,
        appealQueueId: null,
      }
    }

    case "comment_reaction": {
      const others = Math.max(0, notification.data.count - 1)
      if (others > 0) {
        return {
          message: novelTitle
            ? t("notifications.messages.commentReactionGrouped", {
                actor: actorName,
                others: formatNumber(others),
                novel: novelTitle,
              })
            : t("notifications.messages.commentReactionGroupedNoNovel", {
                actor: actorName,
                others: formatNumber(others),
              }),
          detail: null,
          appealQueueId: null,
        }
      }
      return {
        message: novelTitle
          ? t("notifications.messages.commentReactionSingle", {
              actor: actorName,
              novel: novelTitle,
            })
          : t("notifications.messages.commentReactionSingleNoNovel", {
              actor: actorName,
            }),
        detail: null,
        appealQueueId: null,
      }
    }

    case "novel_comment": {
      const novel = novelTitle ?? t("notifications.defaultNovel")
      const others = Math.max(0, notification.data.count - 1)
      if (others > 0) {
        return {
          message: t("notifications.messages.novelCommentGrouped", {
            actor: actorName,
            others: formatNumber(others),
            novel,
          }),
          detail: null,
          appealQueueId: null,
        }
      }
      return {
        message: t("notifications.messages.novelCommentSingle", {
          actor: actorName,
          novel,
        }),
        detail: null,
        appealQueueId: null,
      }
    }

    case "moderation_result": {
      const { data } = notification
      if ("event" in data && data.event === "staff_edit") {
        return {
          message: novelTitle
            ? t("notifications.messages.moderationStaffEdit", {
                novel: novelTitle,
              })
            : t("notifications.messages.moderationStaffEditNoNovel"),
          detail: null,
          appealQueueId: null,
        }
      }

      const target = getTargetLabel(data.targetType, true)
      const detail = data.reason
        ? t("notifications.reasonPrefix", { reason: data.reason })
        : null
      const appealQueueId = data.canAppeal ? data.queueId : null

      if (data.event === "takedown") {
        return {
          message: novelTitle
            ? t("notifications.messages.moderationTakedown", {
                target,
                novel: novelTitle,
              })
            : t("notifications.messages.moderationTakedownNoNovel", { target }),
          detail,
          appealQueueId,
        }
      }

      if (data.approved) {
        return {
          message: novelTitle
            ? t("notifications.messages.moderationApproved", {
                target,
                novel: novelTitle,
              })
            : t("notifications.messages.moderationApprovedNoNovel", { target }),
          detail,
          appealQueueId,
        }
      }

      return {
        message: novelTitle
          ? t("notifications.messages.moderationRejected", {
              target,
              novel: novelTitle,
            })
          : t("notifications.messages.moderationRejectedNoNovel", { target }),
        detail,
        appealQueueId,
      }
    }

    case "report_result": {
      const target = getTargetLabel(notification.data.targetType)
      return {
        message: notification.data.actionTaken
          ? t("notifications.messages.reportActionTaken", { target })
          : t("notifications.messages.reportNoAction", { target }),
        detail: null,
        appealQueueId: null,
      }
    }

    case "author_request_result": {
      const detail = notification.data.reason
        ? t("notifications.reasonPrefix", { reason: notification.data.reason })
        : null
      return {
        message: notification.data.approved
          ? t("notifications.messages.authorRequestApproved")
          : t("notifications.messages.authorRequestRejected"),
        detail,
        appealQueueId: null,
      }
    }

    case "comment_hidden": {
      const detail = notification.data.reason
        ? t("notifications.reasonPrefix", { reason: notification.data.reason })
        : null
      if (notification.data.status === "flagged") {
        return {
          message: novelTitle
            ? t("notifications.messages.commentHiddenFlagged", {
                novel: novelTitle,
              })
            : t("notifications.messages.commentHiddenFlaggedNoNovel"),
          detail,
          appealQueueId: null,
        }
      }
      return {
        message: novelTitle
          ? t("notifications.messages.commentHiddenRejected", {
              novel: novelTitle,
            })
          : t("notifications.messages.commentHiddenRejectedNoNovel"),
        detail,
        appealQueueId: null,
      }
    }

    case "warning": {
      const { data } = notification
      if (data.event === "warning") {
        return {
          message: t("notifications.messages.warningNotice", {
            message: data.message,
          }),
          detail: null,
          appealQueueId: null,
        }
      }
      if (data.event === "muted") {
        const until = formatFullNotificationDateTime(data.until)
        return {
          message: t("notifications.messages.warningMuted", { until }),
          detail: data.reason
            ? t("notifications.reasonPrefix", { reason: data.reason })
            : null,
          appealQueueId: null,
        }
      }
      if (data.event === "banned") {
        const message = data.until
          ? t("notifications.messages.warningBannedUntil", {
              until: formatFullNotificationDateTime(data.until),
            })
          : t("notifications.messages.warningBannedPermanent")
        return {
          message,
          detail: data.reason
            ? t("notifications.reasonPrefix", { reason: data.reason })
            : null,
          appealQueueId: null,
        }
      }
      return {
        message: t("notifications.messages.warningGeneric"),
        detail: data.reason
          ? t("notifications.reasonPrefix", { reason: data.reason })
          : null,
        appealQueueId: null,
      }
    }
  }
}

const SAFE_SLUG_RE = /^[a-z0-9-]+$/i

function toSafeSlugSegment(slug: string | undefined | null): string | null {
  if (!slug || !SAFE_SLUG_RE.test(slug)) return null
  return encodeURIComponent(slug)
}

function toSafeChapterNumber(value: number | undefined | null): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return null
  }
  return value
}

/**
 * Constructs a strictly internal path starting with "/" from validated IDs/slugs.
 * Never consumes raw external URLs from payload data. Returns null when insufficient
 * data exists so the caller stays on `/me/thong-bao` and only marks as read.
 */
export function resolveNotificationHref(
  notification: Notification
): string | null {
  const safeSlug = toSafeSlugSegment(notification.novel?.slug)
  const chapterNumber = toSafeChapterNumber(notification.chapter?.number)
  const safeCommentId = notification.commentId
    ? encodeURIComponent(notification.commentId)
    : null

  let candidate: string | null = null

  switch (notification.type) {
    case "new_chapter": {
      if (safeSlug) {
        const targetChapter =
          chapterNumber ?? toSafeChapterNumber(notification.data.lastNumber)
        candidate = targetChapter
          ? `/truyen/${safeSlug}/chuong-${targetChapter}`
          : `/truyen/${safeSlug}`
      }
      break
    }

    case "comment_reply":
    case "comment_reaction":
    case "comment_hidden": {
      if (safeSlug) {
        const basePath = chapterNumber
          ? `/truyen/${safeSlug}/chuong-${chapterNumber}`
          : `/truyen/${safeSlug}`
        candidate = safeCommentId
          ? `${basePath}#comment-${safeCommentId}`
          : basePath
      }
      break
    }

    case "novel_comment": {
      if (safeSlug) {
        const basePath = chapterNumber
          ? `/truyen/${safeSlug}/chuong-${chapterNumber}`
          : `/truyen/${safeSlug}`
        candidate = safeCommentId
          ? `${basePath}#comment-${safeCommentId}`
          : basePath
      }
      break
    }

    case "moderation_result": {
      if (safeSlug) {
        candidate = chapterNumber
          ? `/truyen/${safeSlug}/chuong-${chapterNumber}`
          : `/truyen/${safeSlug}`
      }
      break
    }

    case "author_request_result": {
      candidate = "/me/bao-mat"
      break
    }

    case "report_result":
    case "warning": {
      if (safeSlug) {
        candidate = chapterNumber
          ? `/truyen/${safeSlug}/chuong-${chapterNumber}`
          : `/truyen/${safeSlug}`
      }
      break
    }
  }

  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return null
  }
  return candidate
}
