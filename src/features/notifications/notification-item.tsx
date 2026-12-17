"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { cn } from "cn"
import {
  AlertTriangleIcon,
  AwardIcon,
  BookOpenIcon,
  CheckIcon,
  EyeOffIcon,
  FlagIcon,
  HeartIcon,
  MessageSquareIcon,
  ScaleIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AppealDialog } from "@/features/comments/appeal-dialog"
import {
  formatFullNotificationDateTime,
  formatNotificationCopy,
  formatRelativeNotificationTime,
  getNotificationTypeLabel,
  resolveNotificationHref,
} from "@/features/notifications/notification-format"
import type { Notification, NotificationType } from "@/lib/contracts/notifications"

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function TypeIcon({ type }: { type: NotificationType }) {
  const className = "size-4 shrink-0"
  switch (type) {
    case "new_chapter":
      return <BookOpenIcon aria-hidden="true" className={className} />
    case "comment_reply":
    case "novel_comment":
      return <MessageSquareIcon aria-hidden="true" className={className} />
    case "comment_reaction":
      return <HeartIcon aria-hidden="true" className={className} />
    case "moderation_result":
      return <ShieldCheckIcon aria-hidden="true" className={className} />
    case "report_result":
      return <FlagIcon aria-hidden="true" className={className} />
    case "author_request_result":
      return <AwardIcon aria-hidden="true" className={className} />
    case "comment_hidden":
      return <EyeOffIcon aria-hidden="true" className={className} />
    case "warning":
      return <AlertTriangleIcon aria-hidden="true" className={className} />
  }
}

export interface NotificationItemProps {
  notification: Notification
  onMarkRead: (
    id: number,
    options?: { navigating?: boolean }
  ) => Promise<void>
}

export function NotificationItem({
  notification,
  onMarkRead,
}: NotificationItemProps) {
  const router = useRouter()
  const [appealOpen, setAppealOpen] = React.useState(false)
  const [appealedLocally, setAppealedLocally] = React.useState(false)
  const [isMarking, setIsMarking] = React.useState(false)
  const appealTriggerRef = React.useRef<HTMLButtonElement>(null)

  const isUnread = notification.readAt === null
  const { message, detail, appealQueueId } = React.useMemo(
    () => formatNotificationCopy(notification),
    [notification]
  )
  const href = React.useMemo(
    () => resolveNotificationHref(notification),
    [notification]
  )
  const typeLabel = getNotificationTypeLabel(notification.type)

  const handleActivate = () => {
    if (isUnread) {
      void onMarkRead(notification.id, { navigating: Boolean(href) })
    }
    if (href) {
      router.push(href)
    }
  }

  const handleMarkReadOnly = async () => {
    if (!isUnread || isMarking) return
    setIsMarking(true)
    try {
      await onMarkRead(notification.id, { navigating: false })
    } finally {
      setIsMarking(false)
    }
  }

  const canActivate = Boolean(href) || isUnread
  const isWarning =
    notification.type === "warning" || notification.type === "comment_hidden"

  const bodyContent = (
    <div className="min-w-0 flex-1 space-y-1 text-left">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-medium">
          {typeLabel}
        </Badge>
        {isUnread ? (
          <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-medium">
            <span
              aria-hidden="true"
              className="mr-1 inline-block size-1.5 rounded-full bg-primary"
            />
            {t("notifications.unreadBadge")}
          </Badge>
        ) : null}
        <time
          dateTime={notification.createdAt}
          title={formatFullNotificationDateTime(notification.createdAt)}
          className="text-xs text-muted-foreground"
        >
          {formatRelativeNotificationTime(notification.createdAt)}
        </time>
      </div>

      <p
        className={cn(
          "break-words text-sm leading-relaxed text-foreground",
          isUnread && "font-medium"
        )}
      >
        {message}
      </p>

      {detail ? (
        <p className="break-words text-xs leading-relaxed text-muted-foreground">
          {detail}
        </p>
      ) : null}
    </div>
  )

  return (
    <article
      data-unread={isUnread ? "true" : "false"}
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-4 transition-colors sm:flex-row sm:items-start sm:justify-between",
        isUnread
          ? "border-primary/35 bg-primary/5"
          : "border-border bg-card"
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {notification.actor ? (
          <Avatar size="default" className="mt-0.5 shrink-0">
            {notification.actor.avatarUrl ? (
              <AvatarImage
                src={notification.actor.avatarUrl}
                alt={notification.actor.displayName}
              />
            ) : null}
            <AvatarFallback>
              {getInitials(notification.actor.displayName)}
            </AvatarFallback>
          </Avatar>
        ) : (
          <div
            aria-hidden="true"
            className={cn(
              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border",
              isWarning
                ? "border-warning-border bg-warning-bg text-warning-text"
                : "border-border bg-muted/60 text-muted-foreground"
            )}
          >
            <TypeIcon type={notification.type} />
          </div>
        )}

        {canActivate ? (
          <button
            type="button"
            onClick={handleActivate}
            className="min-w-0 flex-1 cursor-pointer rounded-md text-left outline-none transition-colors hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {bodyContent}
          </button>
        ) : (
          bodyContent
        )}
      </div>

      {(isUnread || appealQueueId) ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:self-center">
          {appealQueueId ? (
            appealedLocally ? (
              <Badge variant="outline" className="h-8 px-2.5 text-xs">
                {t("notifications.appealSubmittedLabel")}
              </Badge>
            ) : (
              <Button
                ref={appealTriggerRef}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAppealOpen(true)}
                className="min-h-9"
              >
                <ScaleIcon aria-hidden="true" className="size-3.5" />
                <span>{t("notifications.appealButton")}</span>
              </Button>
            )
          ) : null}

          {isUnread ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={isMarking}
              aria-label={t("notifications.markReadAria")}
              onClick={() => void handleMarkReadOnly()}
              className="min-h-9 text-xs text-muted-foreground hover:text-foreground"
            >
              <CheckIcon aria-hidden="true" className="size-3.5" />
              <span>{t("notifications.markReadButton")}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {appealQueueId ? (
        <AppealDialog
          open={appealOpen}
          onOpenChange={setAppealOpen}
          appealQueueId={appealQueueId}
          title={t("notifications.appealDialogTitle")}
          description={t("notifications.appealDialogDesc")}
          returnFocusToRef={appealTriggerRef}
          onAppealed={() => setAppealedLocally(true)}
        />
      ) : null}
    </article>
  )
}
