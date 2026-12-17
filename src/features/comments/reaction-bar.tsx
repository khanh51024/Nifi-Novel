"use client"

import * as React from "react"
import { ChevronDownIcon, ThumbsUpIcon } from "lucide-react"
import { cn } from "cn"

import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  removeCommentReaction,
  setCommentReaction,
  type ReactionMutationResult,
} from "@/features/comments/comments-api"
import { CommunityApiError } from "@/features/reports/problem"
import type { ReactionCounts, ReactionType } from "@/lib/contracts/community"

export const REACTION_DEFINITIONS: ReadonlyArray<{
  type: ReactionType
  emoji: string
  labelKey:
    | "comments.reactions.like"
    | "comments.reactions.love"
    | "comments.reactions.haha"
    | "comments.reactions.wow"
    | "comments.reactions.sad"
    | "comments.reactions.angry"
}> = [
  { type: "like", emoji: "👍", labelKey: "comments.reactions.like" },
  { type: "love", emoji: "❤️", labelKey: "comments.reactions.love" },
  { type: "haha", emoji: "😆", labelKey: "comments.reactions.haha" },
  { type: "wow", emoji: "😮", labelKey: "comments.reactions.wow" },
  { type: "sad", emoji: "😢", labelKey: "comments.reactions.sad" },
  { type: "angry", emoji: "😠", labelKey: "comments.reactions.angry" },
]

function computeOptimisticReaction(
  previous: ReactionMutationResult,
  nextReaction: ReactionType | null
): ReactionMutationResult {
  const counts: ReactionCounts = { ...previous.reactionCounts }
  let total = previous.reactionTotal

  if (previous.myReaction) {
    counts[previous.myReaction] = Math.max(0, counts[previous.myReaction] - 1)
    total = Math.max(0, total - 1)
  }
  if (nextReaction) {
    counts[nextReaction] = counts[nextReaction] + 1
    total = total + 1
  }

  return {
    reactionCounts: counts,
    reactionTotal: total,
    myReaction: nextReaction,
  }
}

export interface ReactionBarProps {
  commentId: string
  reactionCounts: ReactionCounts
  reactionTotal: number
  myReaction: ReactionType | null
  disabled?: boolean
  isAuthenticated: boolean
  onReactionUpdated: (
    commentId: string,
    result: ReactionMutationResult
  ) => void
}

export function ReactionBar({
  commentId,
  reactionCounts,
  reactionTotal,
  myReaction,
  disabled = false,
  isAuthenticated,
  onReactionUpdated,
}: ReactionBarProps) {
  const [trayOpen, setTrayOpen] = React.useState(false)
  const [isMutating, setIsMutating] = React.useState(false)

  const hoverOpenTimerRef = React.useRef<number | null>(null)
  const hoverCloseTimerRef = React.useRef<number | null>(null)
  const longPressTimerRef = React.useRef<number | null>(null)
  const longPressTriggeredRef = React.useRef(false)
  const openedByRef = React.useRef<"hover" | "trigger">("trigger")
  const reactionButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([])

  React.useEffect(() => {
    return () => {
      if (hoverOpenTimerRef.current !== null) {
        window.clearTimeout(hoverOpenTimerRef.current)
      }
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current)
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current)
      }
    }
  }, [])

  const clearHoverTimers = () => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  const applyReaction = async (target: ReactionType | null) => {
    if (disabled || isMutating) return
    clearHoverTimers()
    clearLongPressTimer()
    if (!isAuthenticated) {
      notify.info(t("comments.reactions.guestNotice"), {
        id: "reaction-guest",
      })
      return
    }

    const previous: ReactionMutationResult = {
      reactionCounts: { ...reactionCounts },
      reactionTotal,
      myReaction,
    }
    const optimistic = computeOptimisticReaction(previous, target)

    setTrayOpen(false)
    setIsMutating(true)
    onReactionUpdated(commentId, optimistic)

    try {
      const result =
        target === null
          ? await removeCommentReaction(commentId)
          : await setCommentReaction(commentId, target)
      onReactionUpdated(commentId, result)
    } catch (error) {
      onReactionUpdated(commentId, previous)
      if (error instanceof CommunityApiError) {
        notify.error(error.message, { id: error.problem.code })
      } else {
        notify.error(t("comments.errors.reaction"))
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handlePrimaryClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false
      return
    }
    const nextReaction = myReaction ? null : "like"
    void applyReaction(nextReaction)
  }

  const activeDef = myReaction
    ? REACTION_DEFINITIONS.find((item) => item.type === myReaction)
    : undefined

  const topReactions = REACTION_DEFINITIONS.map((def) => ({
    ...def,
    count: reactionCounts[def.type],
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)

  const summaryBreakdown = topReactions
    .map((item) => `${formatNumber(item.count)} ${t(item.labelKey)}`)
    .join(", ")
  const summaryAria =
    reactionTotal > 0
      ? t("comments.reactions.summaryAria", {
          total: formatNumber(reactionTotal),
          breakdown: summaryBreakdown,
        })
      : undefined

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover open={trayOpen} onOpenChange={setTrayOpen}>
        <div
          className="inline-flex items-center rounded-md"
          onPointerEnter={(event) => {
            if (event.pointerType === "touch" || disabled || isMutating) return
            clearHoverTimers()
            hoverOpenTimerRef.current = window.setTimeout(() => {
              openedByRef.current = "hover"
              setTrayOpen(true)
            }, 180)
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "touch") return
            clearHoverTimers()
            hoverCloseTimerRef.current = window.setTimeout(() => {
              setTrayOpen(false)
            }, 220)
          }}
        >
          <Button
            type="button"
            variant={myReaction ? "secondary" : "ghost"}
            size="sm"
            disabled={disabled || isMutating}
            aria-pressed={Boolean(myReaction)}
            onClick={handlePrimaryClick}
            onPointerDown={(event) => {
              if (event.pointerType !== "touch" || disabled || isMutating) return
              longPressTriggeredRef.current = false
              clearLongPressTimer()
              longPressTimerRef.current = window.setTimeout(() => {
                longPressTriggeredRef.current = true
                openedByRef.current = "trigger"
                setTrayOpen(true)
              }, 420)
            }}
            onPointerUp={clearLongPressTimer}
            onPointerCancel={clearLongPressTimer}
            className={cn(
              "min-h-8 gap-1.5 px-2 text-xs",
              myReaction ? "font-semibold text-primary" : "text-muted-foreground"
            )}
          >
            {activeDef ? (
              <span aria-hidden="true" className="text-sm leading-none">
                {activeDef.emoji}
              </span>
            ) : (
              <ThumbsUpIcon aria-hidden="true" className="size-3.5" />
            )}
            <span>
              {activeDef ? t(activeDef.labelKey) : t("comments.reactions.like")}
            </span>
          </Button>

          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={disabled || isMutating}
              aria-label={t("comments.reactions.chooseAria")}
              aria-expanded={trayOpen}
              onClick={() => {
                openedByRef.current = "trigger"
              }}
              className="min-h-8 min-w-7 text-muted-foreground"
            >
              <ChevronDownIcon aria-hidden="true" className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </div>

        <PopoverContent
          align="start"
          side="top"
          sideOffset={6}
          onPointerEnter={() => clearHoverTimers()}
          onPointerLeave={(event) => {
            if (event.pointerType === "touch") return
            clearHoverTimers()
            hoverCloseTimerRef.current = window.setTimeout(() => {
              setTrayOpen(false)
            }, 180)
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (openedByRef.current !== "trigger") return
            const targetIndex = myReaction
              ? Math.max(
                  0,
                  REACTION_DEFINITIONS.findIndex((r) => r.type === myReaction)
                )
              : 0

            // Wait until Popper finishes measuring and removes `visibility: hidden` before focusing.
            let attempts = 0
            const focusWhenVisible = () => {
              const target = reactionButtonRefs.current[targetIndex]
              if (!target || !target.isConnected) return
              if (window.getComputedStyle(target).visibility !== "hidden") {
                target.focus()
                return
              }
              if (attempts < 10) {
                attempts += 1
                window.requestAnimationFrame(focusWhenVisible)
              }
            }
            focusWhenVisible()
          }}
          className="w-auto p-1.5"
        >
          <div
            role="group"
            aria-label={t("comments.reactions.trayAria")}
            className="flex items-center gap-1"
            onKeyDown={(event) => {
              const currentIdx = reactionButtonRefs.current.findIndex(
                (btn) => btn === document.activeElement
              )
              if (currentIdx === -1) return
              if (event.key === "ArrowRight") {
                event.preventDefault()
                const next = (currentIdx + 1) % REACTION_DEFINITIONS.length
                reactionButtonRefs.current[next]?.focus()
              } else if (event.key === "ArrowLeft") {
                event.preventDefault()
                const prev =
                  (currentIdx - 1 + REACTION_DEFINITIONS.length) %
                  REACTION_DEFINITIONS.length
                reactionButtonRefs.current[prev]?.focus()
              }
            }}
          >
            {REACTION_DEFINITIONS.map((def, index) => {
              const isSelected = myReaction === def.type
              const count = reactionCounts[def.type]
              return (
                <button
                  key={def.type}
                  ref={(el) => {
                    reactionButtonRefs.current[index] = el
                  }}
                  type="button"
                  aria-label={
                    count > 0
                      ? t("comments.reactions.optionWithCountAria", {
                          label: t(def.labelKey),
                          count: formatNumber(count),
                        })
                      : t(def.labelKey)
                  }
                  aria-pressed={isSelected}
                  onClick={() =>
                    void applyReaction(isSelected ? null : def.type)
                  }
                  className={cn(
                    "inline-flex size-9 items-center justify-center rounded-full text-lg transition-transform hover:scale-115 hover:bg-accent focus-visible:bg-accent",
                    isSelected && "bg-accent ring-2 ring-primary"
                  )}
                >
                  <span aria-hidden="true">{def.emoji}</span>
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>

      {reactionTotal > 0 ? (
        <div
          aria-label={summaryAria}
          title={summaryBreakdown}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground"
        >
          <span aria-hidden="true" className="inline-flex items-center -space-x-0.5">
            {topReactions.map((item) => (
              <span key={item.type} className="leading-none">
                {item.emoji}
              </span>
            ))}
          </span>
          <span className="font-medium text-foreground tabular-nums">
            {formatNumber(reactionTotal)}
          </span>
          <span className="sr-only">{summaryAria}</span>
        </div>
      ) : null}
    </div>
  )
}
