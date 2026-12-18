"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { cn } from "cn"
import {
  CheckCircle2Icon,
  EyeIcon,
  FilePenLineIcon,
  HelpCircleIcon,
  RefreshCwIcon,
  ScaleIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import {
  InlineAlert,
  type InlineAlertVariant,
} from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import {
  contentStatusQueryKeys,
  fetchContentStatus,
  formatContentStatusRateLimitMessage,
  StudioNovelsApiError,
} from "@/features/content-status/content-status-api"
import { ModerationAppealDialog } from "@/features/content-status/moderation-appeal-dialog"
import {
  studioChaptersQueryKeys,
  submitStudioChapters,
  withdrawStudioChapter,
} from "@/features/studio/chapters/studio-chapters-api"
import {
  setStudioNovelHidden,
  studioNovelsQueryKeys,
  submitStudioNovel,
  withdrawStudioNovel,
} from "@/features/studio/novels/studio-novels-api"
import {
  CONTENT_REASON_NOTICES,
  contentReasonActions,
  type ContentReason,
  type ContentReasonCode,
} from "@/lib/contracts/content-status"
import type { ContentType } from "@/lib/schemas/content-status"

export type ModerationReasonCode = ContentReasonCode

export interface StaticModerationNoticeProps {
  code: ModerationReasonCode
  reason?: string
  canAppeal?: boolean
  onAction?: () => void
  onAppeal?: () => void
  className?: string
}

export interface InteractiveModerationNoticeProps {
  targetType: ContentType
  targetId: string
  novelId?: string
  editHref?: string
  hideEditAction?: boolean
  onEdit?: () => void
  onActionSuccess?: () => void | Promise<void>
  triggerLabel?: string
  size?: "xs" | "sm"
  className?: string
}

export type ModerationNoticeProps =
  | InteractiveModerationNoticeProps
  | StaticModerationNoticeProps

const VARIANT_BY_CODE: Record<ContentReasonCode, InlineAlertVariant> = {
  NOVEL_DRAFT: "info",
  CHAPTER_DRAFT: "info",
  NOVEL_PENDING: "warning",
  CHAPTER_PENDING: "warning",
  NOVEL_REJECTED: "error",
  CHAPTER_REJECTED: "error",
  COMMENT_REJECTED: "error",
  COMMENT_PENDING: "warning",
  COMMENT_FLAGGED: "warning",
  NOVEL_FLAGGED: "warning",
  CHAPTER_FLAGGED: "warning",
  COMMENT_DRAFT: "info",
  RATING_PENDING: "warning",
  RATING_FLAGGED: "warning",
  RATING_REJECTED: "error",
  NOVEL_HIDDEN_BY_AUTHOR: "info",
  NOVEL_DELETED: "error",
  CHAPTER_DELETED: "error",
  COMMENT_DELETED: "error",
  NO_PUBLIC_CHAPTER: "warning",
  MATURE_ONLY: "info",
  NOVEL_REVISION_PENDING: "info",
  CHAPTER_REVISION_PENDING: "info",
  NOT_AVAILABLE: "info",
}

const STATIC_HAS_PRIMARY_ACTION = new Set<ContentReasonCode>([
  "NOVEL_DRAFT",
  "CHAPTER_DRAFT",
  "NOVEL_PENDING",
  "CHAPTER_PENDING",
  "NOVEL_REJECTED",
  "CHAPTER_REJECTED",
  "COMMENT_REJECTED",
  "NOVEL_HIDDEN_BY_AUTHOR",
  "NOVEL_DELETED",
  "CHAPTER_DELETED",
  "COMMENT_DELETED",
  "NO_PUBLIC_CHAPTER",
  "NOVEL_REVISION_PENDING",
  "CHAPTER_REVISION_PENDING",
])

const STATIC_HAS_APPEAL_ACTION = new Set<ContentReasonCode>([
  "NOVEL_REJECTED",
  "CHAPTER_REJECTED",
  "COMMENT_REJECTED",
  "RATING_REJECTED",
])

function subscribeMobileQuery(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {}
  }
  const mq = window.matchMedia("(max-width: 639px)")
  mq.addEventListener("change", callback)
  return () => mq.removeEventListener("change", callback)
}

function getMobileSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false
  }
  return window.matchMedia("(max-width: 639px)").matches
}

function useIsMobileViewport(): boolean {
  return React.useSyncExternalStore(
    subscribeMobileQuery,
    getMobileSnapshot,
    () => false
  )
}

function StaticModerationNotice({
  code,
  reason,
  canAppeal = false,
  onAction,
  onAppeal,
  className,
}: StaticModerationNoticeProps) {
  const message = t(`moderation.${code}.message`, {
    reason: reason ?? t("common.states.errorTitle"),
  })

  const showPrimary = STATIC_HAS_PRIMARY_ACTION.has(code) && Boolean(onAction)
  const showAppeal =
    canAppeal && STATIC_HAS_APPEAL_ACTION.has(code) && Boolean(onAppeal)

  const actionNode =
    showPrimary || showAppeal ? (
      <div className="flex flex-wrap gap-2">
        {showPrimary ? (
          <Button type="button" size="sm" variant="outline" onClick={onAction}>
            {t(`moderation.${code}.action`)}
          </Button>
        ) : null}
        {showAppeal ? (
          <Button type="button" size="sm" variant="secondary" onClick={onAppeal}>
            {t(`moderation.${code}.appealAction`)}
          </Button>
        ) : null}
      </div>
    ) : undefined

  return (
    <InlineAlert
      variant={VARIANT_BY_CODE[code]}
      description={message}
      action={actionNode}
      className={className}
    />
  )
}

function InteractiveModerationNotice({
  targetType,
  targetId,
  novelId,
  editHref,
  hideEditAction = false,
  onEdit,
  onActionSuccess,
  triggerLabel,
  size = "sm",
  className,
}: InteractiveModerationNoticeProps) {
  const queryClient = useQueryClient()
  const isMobile = useIsMobileViewport()
  const triggerRef = React.useRef<HTMLButtonElement>(null)

  const [open, setOpen] = React.useState(false)
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [actionError, setActionError] = React.useState<string | null>(null)
  const [appealQueueId, setAppealQueueId] = React.useState<string | null>(null)
  const [appealedQueueIds, setAppealedQueueIds] = React.useState<
    ReadonlySet<string>
  >(() => new Set())

  const statusQuery = useQuery({
    queryKey: contentStatusQueryKeys.detail(targetType, targetId),
    queryFn: ({ signal }) => fetchContentStatus(targetType, targetId, signal),
    enabled: open,
    staleTime: 0,
    gcTime: 60_000,
    retry: false,
  })

  const invalidateRelatedQueries = React.useCallback(async () => {
    const tasks: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({
        queryKey: contentStatusQueryKeys.detail(targetType, targetId),
      }),
    ]
    if (targetType === "novel") {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: studioNovelsQueryKeys.all }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(targetId),
        })
      )
    } else if (targetType === "chapter") {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: studioChaptersQueryKeys.detail(targetId),
        })
      )
      if (novelId) {
        tasks.push(
          queryClient.invalidateQueries({
            queryKey: studioChaptersQueryKeys.byNovel(novelId),
          }),
          queryClient.invalidateQueries({
            queryKey: studioNovelsQueryKeys.detail(novelId),
          })
        )
      }
    }
    await Promise.all(tasks)
    await onActionSuccess?.()
  }, [novelId, onActionSuccess, queryClient, targetId, targetType])

  const runAction = React.useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyKey !== null) return
      setBusyKey(key)
      setActionError(null)
      try {
        await fn()
        await invalidateRelatedQueries()
      } catch (err) {
        if (err instanceof StudioNovelsApiError) {
          setActionError(err.message)
          notify.error(err.message, {
            id: err.problem.code,
            requestId: err.problem.requestId,
          })
        } else {
          const fallback = t("errors.UNKNOWN")
          setActionError(fallback)
          notify.error(fallback)
        }
      } finally {
        setBusyKey(null)
      }
    },
    [busyKey, invalidateRelatedQueries]
  )

  const resolvedEditHref = React.useMemo(() => {
    if (hideEditAction) return undefined
    if (editHref) return editHref
    if (targetType === "novel") {
      return `/studio/truyen/${encodeURIComponent(targetId)}`
    }
    if (targetType === "chapter") {
      return `/studio/chuong/${encodeURIComponent(targetId)}${
        novelId ? `?novel=${encodeURIComponent(novelId)}` : ""
      }`
    }
    return undefined
  }, [editHref, hideEditAction, novelId, targetId, targetType])

  const renderReasonActions = (reason: ContentReason) => {
    const actions = contentReasonActions(reason)
    const nodes: React.ReactNode[] = []
    const isAppealedLocally =
      reason.queueId !== null && appealedQueueIds.has(reason.queueId)

    for (const action of actions) {
      if (action === "none") continue

      if (action === "submit") {
        if (reason.code === "NO_PUBLIC_CHAPTER") {
          nodes.push(
            <Button key="submit-chapters" asChild size="sm" variant="outline">
              <Link
                href={`/studio/truyen/${encodeURIComponent(targetId)}/chuong`}
                onClick={() => setOpen(false)}
              >
                <SendIcon aria-hidden="true" className="size-3.5" />
                <span>{t("contentStatus.actions.submitChapters")}</span>
              </Link>
            </Button>
          )
        } else if (targetType === "novel") {
          const key = `submit-${reason.code}`
          nodes.push(
            <Button
              key={key}
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction(key, async () => {
                  await submitStudioNovel(targetId)
                  notify.success(t("contentStatus.toasts.novelSubmitted"))
                })
              }
            >
              {busyKey === key ? (
                <Spinner size="sm" />
              ) : (
                <SendIcon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("contentStatus.actions.submit")}</span>
            </Button>
          )
        } else if (targetType === "chapter" && novelId) {
          const key = `submit-${reason.code}`
          nodes.push(
            <Button
              key={key}
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction(key, async () => {
                  await submitStudioChapters(novelId, [targetId])
                  notify.success(t("contentStatus.toasts.chapterSubmitted"))
                })
              }
            >
              {busyKey === key ? (
                <Spinner size="sm" />
              ) : (
                <SendIcon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("contentStatus.actions.submit")}</span>
            </Button>
          )
        }
        continue
      }

      if (action === "withdraw") {
        if (targetType === "novel" || targetType === "chapter") {
          const key = `withdraw-${reason.code}`
          const isRevision = reason.code.endsWith("_REVISION_PENDING")
          nodes.push(
            <Button
              key={key}
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction(key, async () => {
                  const result =
                    targetType === "novel"
                      ? await withdrawStudioNovel(targetId)
                      : await withdrawStudioChapter(targetId)
                  notify.success(
                    result.withdrawn === "revision"
                      ? t("contentStatus.toasts.withdrawnRevision")
                      : t("contentStatus.toasts.withdrawnSubmission")
                  )
                })
              }
            >
              {busyKey === key ? (
                <Spinner size="sm" />
              ) : (
                <Undo2Icon aria-hidden="true" className="size-3.5" />
              )}
              <span>
                {isRevision
                  ? t("contentStatus.actions.withdrawRevision")
                  : t("contentStatus.actions.withdraw")}
              </span>
            </Button>
          )
        }
        continue
      }

      if (action === "unhide") {
        if (targetType === "novel") {
          const key = `unhide-${reason.code}`
          nodes.push(
            <Button
              key={key}
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction(key, async () => {
                  await setStudioNovelHidden(targetId, false)
                  notify.success(t("contentStatus.toasts.unhidden"))
                })
              }
            >
              {busyKey === key ? (
                <Spinner size="sm" />
              ) : (
                <EyeIcon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("contentStatus.actions.unhide")}</span>
            </Button>
          )
        }
        continue
      }

      if (action === "edit") {
        if (hideEditAction) continue
        if (onEdit) {
          nodes.push(
            <Button
              key={`edit-${reason.code}`}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setOpen(false)
                onEdit()
              }}
            >
              <FilePenLineIcon aria-hidden="true" className="size-3.5" />
              <span>{t("contentStatus.actions.edit")}</span>
            </Button>
          )
        } else if (resolvedEditHref) {
          nodes.push(
            <Button
              key={`edit-${reason.code}`}
              asChild
              size="sm"
              variant="outline"
            >
              <Link href={resolvedEditHref} onClick={() => setOpen(false)}>
                <FilePenLineIcon aria-hidden="true" className="size-3.5" />
                <span>{t("contentStatus.actions.edit")}</span>
              </Link>
            </Button>
          )
        }
        continue
      }

      if (action === "appeal") {
        if (!reason.queueId || isAppealedLocally) continue
        const targetQueueId = reason.queueId
        nodes.push(
          <Button
            key={`appeal-${targetQueueId}`}
            type="button"
            size="sm"
            variant="secondary"
            disabled={busyKey !== null}
            onClick={() => setAppealQueueId(targetQueueId)}
          >
            <ScaleIcon aria-hidden="true" className="size-3.5" />
            <span>{t("contentStatus.actions.appeal")}</span>
          </Button>
        )
      }
    }

    if (isAppealedLocally) {
      nodes.push(
        <span
          key={`appealed-${reason.queueId}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground"
        >
          <CheckCircle2Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{t("contentStatus.appealedLabel")}</span>
        </span>
      )
    }

    if (nodes.length === 0) return null
    return <div className="mt-2 flex flex-wrap items-center gap-2">{nodes}</div>
  }

  const renderBody = () => {
    if (statusQuery.isPending) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 py-3 text-sm text-muted-foreground"
        >
          <Spinner size="sm" />
          <span>{t("contentStatus.loading")}</span>
        </div>
      )
    }

    if (statusQuery.isError) {
      const err = statusQuery.error
      if (
        err instanceof StudioNovelsApiError &&
        (err.status === 429 || err.problem.code === "RATE_LIMITED")
      ) {
        return (
          <InlineAlert
            variant="warning"
            description={formatContentStatusRateLimitMessage(
              err.problem.retryAfter
            )}
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void statusQuery.refetch()}
              >
                <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("common.actions.retry")}</span>
              </Button>
            }
          />
        )
      }

      return (
        <ErrorState
          code={err instanceof StudioNovelsApiError ? err.problem.code : "INTERNAL"}
          title={t("contentStatus.errors.loadFailed")}
          message={err instanceof StudioNovelsApiError ? err.message : undefined}
          requestId={
            err instanceof StudioNovelsApiError
              ? err.problem.requestId
              : undefined
          }
          onRetry={() => void statusQuery.refetch()}
          className="px-4 py-5"
        />
      )
    }

    const status = statusQuery.data
    if (!status) return null

    if (status.visible && status.reasons.length === 0) {
      return (
        <div aria-live="polite">
          <InlineAlert
            variant="info"
            description={t("contentStatus.visibleNow")}
          />
        </div>
      )
    }

    return (
      <div aria-live="polite" className="space-y-3">
        {actionError ? (
          <InlineAlert variant="error" description={actionError} />
        ) : null}

        <ul className="space-y-2.5">
          {status.reasons.map((reason, index) => {
            const config = CONTENT_REASON_NOTICES[reason.code]
            const moderatorReason = reason.reason?.trim()
            const actionsNode = renderReasonActions(reason)

            return (
              <li
                key={`${reason.code}-${reason.queueId ?? index}`}
                className="rounded-lg border border-border bg-background p-3 text-sm text-foreground"
              >
                <p className="font-medium leading-snug">
                  {t(config.messageKey)}
                </p>

                {moderatorReason ? (
                  <p className="mt-1.5 whitespace-pre-wrap break-words rounded-md border border-border/70 bg-background px-2.5 py-1.5 text-xs leading-relaxed text-foreground">
                    <span className="font-medium text-muted-foreground">
                      {t("contentStatus.moderatorReasonLabel")}{" "}
                    </span>
                    <span>{moderatorReason}</span>
                  </p>
                ) : null}

                {actionsNode}
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  const label = triggerLabel ?? t("contentStatus.triggerLabel")

  const triggerButton = (
    <Button
      ref={triggerRef}
      type="button"
      variant="ghost"
      size={size}
      // On WebKit, mousedown on an unfocusable-by-click button bubbles focus to
      // <main tabIndex={-1}>, which can scroll the viewport before mouseup and
      // prevent the click event from reaching the trigger.
      onMouseDown={(event) => {
        event.preventDefault()
      }}
      className={cn(
        "min-h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground",
        className
      )}
    >
      <HelpCircleIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span>{label}</span>
    </Button>
  )

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && appealQueueId !== null) {
      return
    }
    setOpen(nextOpen)
    if (!nextOpen) {
      setActionError(null)
    }
  }

  return (
    <>
      {isMobile ? (
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetTrigger asChild>{triggerButton}</SheetTrigger>
          <SheetContent
            side="bottom"
            className="max-h-[85vh] overflow-y-auto rounded-t-2xl pb-6"
            onInteractOutside={(event) => {
              if (appealQueueId !== null) {
                event.preventDefault()
              }
            }}
            onEscapeKeyDown={(event) => {
              if (appealQueueId !== null) {
                event.preventDefault()
              }
            }}
            onCloseAutoFocus={(event) => {
              const trigger = triggerRef.current
              if (trigger && trigger.isConnected) {
                event.preventDefault()
                trigger.focus({ preventScroll: true })
              }
            }}
          >
            <SheetHeader className="pb-2">
              <SheetTitle>{t("contentStatus.title")}</SheetTitle>
              <SheetDescription>
                {t("contentStatus.description")}
              </SheetDescription>
            </SheetHeader>
            <div className="px-4">{renderBody()}</div>
          </SheetContent>
        </Sheet>
      ) : (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label={t("contentStatus.title")}
            className="w-80 space-y-3 p-4 sm:w-96"
            onInteractOutside={(event) => {
              if (appealQueueId !== null) {
                event.preventDefault()
              }
            }}
            onEscapeKeyDown={(event) => {
              if (appealQueueId !== null) {
                event.preventDefault()
              }
            }}
            onCloseAutoFocus={(event) => {
              const trigger = triggerRef.current
              if (trigger && trigger.isConnected) {
                event.preventDefault()
                trigger.focus({ preventScroll: true })
              }
            }}
          >
            <PopoverHeader>
              <PopoverTitle className="text-sm font-semibold text-foreground">
                {t("contentStatus.title")}
              </PopoverTitle>
              <PopoverDescription className="text-xs">
                {t("contentStatus.description")}
              </PopoverDescription>
            </PopoverHeader>
            {renderBody()}
          </PopoverContent>
        </Popover>
      )}

      {appealQueueId ? (
        <ModerationAppealDialog
          open={appealQueueId !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setAppealQueueId(null)
            }
          }}
          queueId={appealQueueId}
          onAppealed={async () => {
            const submittedId = appealQueueId
            if (submittedId) {
              setAppealedQueueIds((prev) => {
                const next = new Set(prev)
                next.add(submittedId)
                return next
              })
            }
            await invalidateRelatedQueries()
          }}
        />
      ) : null}
    </>
  )
}

export function ModerationNotice(props: ModerationNoticeProps) {
  if ("targetType" in props) {
    return <InteractiveModerationNotice {...props} />
  }
  return <StaticModerationNotice {...props} />
}
