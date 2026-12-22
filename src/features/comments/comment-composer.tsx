"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  ImagePlayIcon,
  LogInIcon,
  SendHorizontalIcon,
  SmileIcon,
  StickerIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"

import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { usePublicFeatureFlags } from "@/components/common/use-public-feature-flags"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { createComment } from "@/features/comments/comments-api"
import { isGiphyConfigured } from "@/features/comments/giphy"
import { StickerImage } from "@/features/comments/sticker-image"
import { CommunityApiError } from "@/features/reports/problem"
import type {
  Comment,
  GifAttachment,
  Sticker,
} from "@/lib/contracts/community"
import {
  commentCreateInputSchema,
  sanitizeCommentText,
} from "@/lib/schemas/community"

const EmojiPickerPanel = dynamic(
  () =>
    import("@/features/comments/emoji-picker-popover").then(
      (mod) => mod.EmojiPickerPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-72 w-72 items-center justify-center gap-2 text-xs text-muted-foreground sm:w-80">
        <Spinner size="sm" label={t("comments.emoji.loading")} />
        <span>{t("comments.emoji.loading")}</span>
      </div>
    ),
  }
)

const MediaPickerPanel = dynamic(
  () =>
    import("@/features/comments/media-picker-popover").then(
      (mod) => mod.MediaPickerPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-64 w-72 items-center justify-center gap-2 text-xs text-muted-foreground sm:w-80">
        <Spinner size="sm" label={t("common.states.loading")} />
        <span>{t("common.states.loading")}</span>
      </div>
    ),
  }
)

const MAX_COMMENT_LENGTH = 2000

interface DraftPayload {
  body: string
  isSpoiler: boolean
}

function getDraftStorageKey(
  novelId: string,
  chapterId: string | null,
  parentId: string | null
): string {
  return `nifinovel:comment-draft:${novelId}:${chapterId ?? "novel"}:${parentId ?? "root"}`
}

function readDraft(key: string): DraftPayload | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return null
    const record = parsed as Record<string, unknown>
    const body = typeof record.body === "string" ? record.body : ""
    const isSpoiler = typeof record.isSpoiler === "boolean" ? record.isSpoiler : false
    return { body, isSpoiler }
  } catch {
    return null
  }
}

function removeDraft(key: string) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage errors.
  }
}

function normalizeDraftLength(text: string): number {
  const cleaned = text
    .replace(/(?!\n)[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .normalize("NFC")
  return [...cleaned].length
}

export interface CommentComposerProps {
  novelId: string
  chapterId?: string | null
  parentId?: string | null
  isAuthenticated: boolean
  returnTo: string
  placeholder?: string
  autoFocus?: boolean
  onCancel?: () => void
  onOptimisticCreate: (optimisticComment: Comment) => void
  onCreateSuccess: (tempId: string, created: Comment) => void
  onCreateError: (tempId: string) => void
}

export function CommentComposer({
  novelId,
  chapterId = null,
  parentId = null,
  isAuthenticated,
  returnTo,
  placeholder,
  autoFocus = false,
  onCancel,
  onOptimisticCreate,
  onCreateSuccess,
  onCreateError,
}: CommentComposerProps) {
  const textareaId = React.useId()
  const spoilerId = React.useId()
  const errorId = React.useId()
  const counterId = React.useId()

  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const mediaTriggersRef = React.useRef<HTMLDivElement>(null)
  const activeMediaTriggerRef = React.useRef<HTMLButtonElement | null>(null)
  const draftKey = React.useMemo(
    () => getDraftStorageKey(novelId, chapterId, parentId),
    [novelId, chapterId, parentId]
  )

  const [body, setBody] = React.useState("")
  const [isSpoiler, setIsSpoiler] = React.useState(false)
  const [gif, setGif] = React.useState<GifAttachment | null>(null)
  const [sticker, setSticker] = React.useState<Sticker | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const [emojiOpen, setEmojiOpen] = React.useState(false)
  const [mediaOpen, setMediaOpen] = React.useState(false)
  const [mediaTab, setMediaTab] = React.useState<"gif" | "sticker">("sticker")
  const [giphyBlocked, setGiphyBlocked] = React.useState(false)

  const { giphy: giphyEnabled } = usePublicFeatureFlags()
  const hasGiphyKey = isGiphyConfigured()
  const gifAvailable = hasGiphyKey && giphyEnabled && !giphyBlocked
  const effectiveMediaTab = gifAvailable ? mediaTab : "sticker"

  // Track Idempotency-Key per unique content payload; reuse only when retrying the exact same payload.
  const idempotencyRef = React.useRef<{
    fingerprint: string
    key: string
  } | null>(null)
  const draftHydratedRef = React.useRef(false)
  const dirtyRef = React.useRef(false)

  React.useEffect(() => {
    dirtyRef.current = false
    if (!isAuthenticated) {
      draftHydratedRef.current = false
      return
    }
    const timer = window.setTimeout(() => {
      if (!dirtyRef.current) {
        const saved = readDraft(draftKey)
        if (saved && (saved.body.length > 0 || saved.isSpoiler)) {
          setBody(saved.body)
          setIsSpoiler(saved.isSpoiler)
        }
      }
      draftHydratedRef.current = true
    }, 0)
    return () => window.clearTimeout(timer)
  }, [draftKey, isAuthenticated])

  React.useEffect(() => {
    if (!isAuthenticated || !draftHydratedRef.current) return

    const timer = window.setTimeout(() => {
      if (body.length === 0 && !isSpoiler) {
        removeDraft(draftKey)
        return
      }
      try {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ body, isSpoiler })
        )
      } catch {
        // Ignore storage quota errors.
      }
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [body, draftKey, isAuthenticated, isSpoiler])

  React.useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus()
    }
  }, [autoFocus])

  const charCount = normalizeDraftLength(body)
  const remaining = Math.max(0, MAX_COMMENT_LENGTH - charCount)
  const isOverLimit = charCount > MAX_COMMENT_LENGTH

  const insertEmojiAtCursor = React.useCallback((emoji: string) => {
    const el = textareaRef.current
    if (!el) {
      setBody((prev) => `${prev}${emoji}`)
      return
    }
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    setBody((prev) => `${prev.slice(0, start)}${emoji}${prev.slice(end)}`)
    setSubmitError(null)

    window.requestAnimationFrame(() => {
      el.focus()
      const cursor = start + emoji.length
      el.setSelectionRange(cursor, cursor)
    })
  }, [])

  const handleGiphyUnavailable = React.useCallback(() => {
    setGiphyBlocked(true)
    setMediaTab("sticker")
    notify.info(t("comments.gif.unavailableNotice"), { id: "giphy-unavailable" })
  }, [])

  if (!isAuthenticated) {
    const signInHref = `/dang-nhap?next=${encodeURIComponent(returnTo)}`
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {parentId ? t("comments.guestReplyPrompt") : t("comments.guestPrompt")}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {onCancel ? (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              {t("common.actions.cancel")}
            </Button>
          ) : null}
          <Button asChild variant="primary" size="sm">
            <Link href={signInHref}>
              <LogInIcon aria-hidden="true" className="size-4" />
              <span>{t("common.actions.signIn")}</span>
            </Link>
          </Button>
        </div>
      </div>
    )
  }

  const submitCurrentComment = async () => {
    if (isPending) return

    const sanitizedBody = sanitizeCommentText(body)
    if ([...sanitizedBody].length > MAX_COMMENT_LENGTH) {
      setSubmitError(t("comments.validation.tooLong"))
      textareaRef.current?.focus()
      return
    }

    const candidate = {
      novelId,
      chapterId,
      parentId,
      body: sanitizedBody.length > 0 ? sanitizedBody : null,
      gif,
      stickerId: sticker?.id ?? null,
      isSpoiler,
    }

    const parsed = commentCreateInputSchema.safeParse(candidate)
    if (!parsed.success) {
      setSubmitError(t("comments.validation.empty"))
      textareaRef.current?.focus()
      return
    }

    const fingerprint = JSON.stringify(parsed.data)
    if (idempotencyRef.current?.fingerprint !== fingerprint) {
      idempotencyRef.current = {
        fingerprint,
        key: crypto.randomUUID(),
      }
    }
    const idempotencyKey = idempotencyRef.current.key

    setSubmitError(null)
    setIsPending(true)

    const tempId = `optimistic-${crypto.randomUUID()}`
    const nowIso = new Date().toISOString()
    const optimisticComment: Comment = {
      id: tempId,
      novelId,
      chapterId,
      parentId,
      author: {
        id: "00000000-0000-4000-8000-000000000000",
        username: "toi",
        displayName: t("comments.optimisticAuthor"),
        avatarUrl: null,
      },
      body: parsed.data.body,
      gif: parsed.data.gif,
      sticker,
      isSpoiler: parsed.data.isSpoiler,
      moderationStatus: "approved",
      hiddenReason: null,
      canAppeal: false,
      appealQueueId: null,
      replyCount: 0,
      reactionCounts: {
        like: 0,
        love: 0,
        haha: 0,
        wow: 0,
        sad: 0,
        angry: 0,
      },
      reactionTotal: 0,
      myReaction: null,
      isMine: true,
      canDelete: true,
      editableUntil: null,
      isDeleted: false,
      createdAt: nowIso,
      editedAt: null,
    }

    onOptimisticCreate(optimisticComment)

    try {
      const created = await createComment(parsed.data, idempotencyKey)
      idempotencyRef.current = null
      removeDraft(draftKey)
      setBody("")
      setIsSpoiler(false)
      setGif(null)
      setSticker(null)
      setSubmitError(null)
      onCreateSuccess(tempId, created)

      if (created.moderationStatus === "pending") {
        notify.info(t("comments.pendingToast"))
      } else {
        notify.success(t("comments.createdToast"))
      }
    } catch (error) {
      onCreateError(tempId)
      if (error instanceof CommunityApiError) {
        setSubmitError(error.message)
        if (
          error.problem.code === "RATE_LIMITED" ||
          error.problem.code === "MAINTENANCE"
        ) {
          notify.fromProblem(error.problem)
        } else if (
          error.problem.code === "NETWORK" ||
          error.problem.status >= 500
        ) {
          notify.fromProblem(error.problem, () => {
            void submitCurrentComment()
          })
        }
      } else {
        const fallback = t("comments.errors.create")
        setSubmitError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsPending(false)
    }
  }

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitCurrentComment()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault()
      void submitCurrentComment()
    }
  }

  const describedBy = [submitError ? errorId : undefined, counterId]
    .filter(Boolean)
    .join(" ")

  return (
    <form
      onSubmit={handleFormSubmit}
      noValidate
      className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-2xs sm:p-4"
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={textareaId} className="text-sm font-medium">
            {parentId ? t("comments.replyInputLabel") : t("comments.composerLabel")}
          </Label>
          <span
            id={counterId}
            aria-live="polite"
            className={cn(
              "text-xs tabular-nums",
              isOverLimit
                ? "font-medium text-destructive-text"
                : "text-muted-foreground"
            )}
          >
            {isOverLimit
              ? t("common.form.charCount", {
                  count: formatNumber(charCount),
                  max: formatNumber(MAX_COMMENT_LENGTH),
                })
              : t("common.form.charsRemaining", {
                  remaining: formatNumber(remaining),
                  max: formatNumber(MAX_COMMENT_LENGTH),
                })}
          </span>
        </div>

        <Textarea
          ref={textareaRef}
          id={textareaId}
          value={body}
          onChange={(event) => {
            dirtyRef.current = true
            setBody(event.target.value)
            if (submitError) setSubmitError(null)
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder ??
            (parentId
              ? t("comments.replyPlaceholder")
              : t("comments.composerPlaceholder"))
          }
          rows={parentId ? 2 : 3}
          aria-invalid={Boolean(submitError) || isOverLimit || undefined}
          aria-describedby={describedBy || undefined}
          disabled={isPending}
          className="min-h-20 max-h-60 resize-y bg-background"
        />
      </div>

      {gif || sticker ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-2.5">
          {gif ? (
            <div className="space-y-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY media URL must be rendered directly as returned. */}
              <img
                src={gif.url}
                alt={t("comments.gif.previewAlt")}
                width={gif.width}
                height={gif.height}
                className="max-h-36 w-auto rounded-md object-contain"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("comments.gif.poweredBy")}
              </p>
            </div>
          ) : sticker ? (
            <div className="flex items-center gap-2.5">
              <StickerImage sticker={sticker} size="md" />
              <span className="text-xs font-medium text-muted-foreground">
                {sticker.name}
              </span>
            </div>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setGif(null)
              setSticker(null)
            }}
            aria-label={t("comments.removeAttachment")}
            className="ml-auto shrink-0"
          >
            <XIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
      ) : null}

      {submitError ? (
        <InlineAlert
          variant="error"
          description={<span id={errorId}>{submitError}</span>}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/70 pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("comments.emoji.buttonLabel")}
                className="min-h-9 gap-1.5 px-2.5"
              >
                <SmileIcon aria-hidden="true" className="size-4" />
                <span className="hidden sm:inline">
                  {t("comments.emoji.buttonShort")}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-[19.25rem] p-2.5 data-closed:animate-none data-open:animate-none sm:w-[21.25rem]"
            >
              <EmojiPickerPanel onSelectEmoji={insertEmojiAtCursor} />
            </PopoverContent>
          </Popover>

          <Popover open={mediaOpen} onOpenChange={setMediaOpen}>
            <PopoverAnchor asChild>
              <div ref={mediaTriggersRef} className="inline-flex items-center gap-1">
                {gifAvailable ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("comments.gif.buttonLabel")}
                    aria-haspopup="dialog"
                    aria-expanded={mediaOpen && mediaTab === "gif"}
                    onClick={(event) => {
                      activeMediaTriggerRef.current = event.currentTarget
                      if (mediaOpen && mediaTab === "gif") {
                        setMediaOpen(false)
                        return
                      }
                      setMediaTab("gif")
                      setMediaOpen(true)
                    }}
                    className="min-h-9 gap-1.5 px-2.5"
                  >
                    <ImagePlayIcon aria-hidden="true" className="size-4" />
                    <span className="text-xs font-medium">
                      {t("comments.media.gifTab")}
                    </span>
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("comments.sticker.buttonLabel")}
                  aria-haspopup="dialog"
                  aria-expanded={mediaOpen && effectiveMediaTab === "sticker"}
                  onClick={(event) => {
                    activeMediaTriggerRef.current = event.currentTarget
                    if (mediaOpen && effectiveMediaTab === "sticker") {
                      setMediaOpen(false)
                      return
                    }
                    setMediaTab("sticker")
                    setMediaOpen(true)
                  }}
                  className="min-h-9 gap-1.5 px-2.5"
                >
                  <StickerIcon aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">
                    {t("comments.media.stickerTab")}
                  </span>
                </Button>
              </div>
            </PopoverAnchor>

            <PopoverContent
              align="start"
              onInteractOutside={(event) => {
                const target = event.target as Node | null
                if (target && mediaTriggersRef.current?.contains(target)) {
                  event.preventDefault()
                }
              }}
              onCloseAutoFocus={(event) => {
                const trigger = activeMediaTriggerRef.current
                if (trigger && trigger.isConnected) {
                  event.preventDefault()
                  trigger.focus()
                }
              }}
              className="w-[19.5rem] p-3 data-closed:animate-none data-open:animate-none sm:w-[21.5rem]"
            >
              <MediaPickerPanel
                activeTab={effectiveMediaTab}
                onTabChange={setMediaTab}
                gifAvailable={gifAvailable}
                onGiphyUnavailable={handleGiphyUnavailable}
                onSelectGif={(selected) => {
                  setGif(selected)
                  setSticker(null)
                  setSubmitError(null)
                  setMediaOpen(false)
                }}
                onSelectSticker={(selected) => {
                  setSticker(selected)
                  setGif(null)
                  setSubmitError(null)
                  setMediaOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>

          <div className="ml-1 flex items-center gap-2 pl-1">
            <Switch
              id={spoilerId}
              size="sm"
              checked={isSpoiler}
              onCheckedChange={(checked) => {
                dirtyRef.current = true
                setIsSpoiler(checked)
              }}
              disabled={isPending}
            />
            <Label
              htmlFor={spoilerId}
              className="cursor-pointer text-xs font-normal text-muted-foreground"
            >
              {t("comments.spoilerToggle")}
            </Label>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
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
            className="min-h-9"
          >
            <SendHorizontalIcon aria-hidden="true" className="size-4" />
            <span>
              {parentId ? t("comments.submitReply") : t("comments.submitButton")}
            </span>
          </Button>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {t("comments.shortcutHint")}
      </p>
    </form>
  )
}
