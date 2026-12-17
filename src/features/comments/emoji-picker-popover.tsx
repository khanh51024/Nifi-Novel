"use client"

import * as React from "react"
import {
  defaultEmojiDataResolver,
  EmojiPicker,
  type EmojiData,
  type EmojiDataResolver,
} from "frimousse"
import { AlertCircleIcon, RefreshCwIcon } from "lucide-react"

import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

const RECENT_EMOJIS_KEY = "nifinovel:recent-emojis"
const MAX_RECENT_EMOJIS = 16

const EMPTY_EMOJI_DATA: EmojiData = {
  locale: "vi",
  emojis: [],
  categories: [],
  skinTones: {
    light: "Sáng",
    "medium-light": "Sáng vừa",
    medium: "Trung bình",
    "medium-dark": "Ngăm vừa",
    dark: "Đậm",
  },
}

function readRecentEmojis(): string[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === "string" && item.length > 0)
      .slice(0, MAX_RECENT_EMOJIS)
  } catch {
    return []
  }
}

function persistRecentEmoji(emoji: string): string[] {
  const next = [emoji, ...readRecentEmojis().filter((item) => item !== emoji)].slice(
    0,
    MAX_RECENT_EMOJIS
  )
  try {
    window.localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
  return next
}

export interface EmojiPickerPanelProps {
  onSelectEmoji: (emoji: string) => void
}

export function EmojiPickerPanel({ onSelectEmoji }: EmojiPickerPanelProps) {
  const [recentEmojis, setRecentEmojis] = React.useState<string[]>(() =>
    readRecentEmojis()
  )
  const [loadState, setLoadState] = React.useState<"loading" | "ready" | "error">(
    "loading"
  )
  const [retryKey, setRetryKey] = React.useState(0)

  const resolveEmojiData = React.useCallback<EmojiDataResolver>(
    async (locale, options) => {
      try {
        const data = await defaultEmojiDataResolver(locale, options)
        if (!options.signal?.aborted) {
          setLoadState("ready")
        }
        return data
      } catch (error) {
        if (options.signal?.aborted) {
          throw error
        }
        // Catch here so frimousse does not emit console.error and we can render a recoverable error state.
        setLoadState("error")
        return EMPTY_EMOJI_DATA
      }
    },
    []
  )

  const handleChoose = React.useCallback(
    (emoji: string) => {
      setRecentEmojis(persistRecentEmoji(emoji))
      onSelectEmoji(emoji)
    },
    [onSelectEmoji]
  )

  const handleRetry = () => {
    setLoadState("loading")
    setRetryKey((prev) => prev + 1)
  }

  return (
    <div className="flex w-72 flex-col gap-2 sm:w-80">
      {recentEmojis.length > 0 ? (
        <div className="space-y-1.5 border-b border-border pb-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t("comments.emoji.recentHeading")}
          </p>
          <div
            role="group"
            aria-label={t("comments.emoji.recentHeading")}
            className="flex flex-wrap gap-1"
          >
            {recentEmojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleChoose(emoji)}
                aria-label={t("comments.emoji.recentItemAria", { emoji })}
                className="inline-flex size-8 items-center justify-center rounded-md text-lg transition-colors hover:bg-accent focus-visible:bg-accent"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {loadState === "error" ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-2 rounded-lg border border-destructive-border bg-destructive-bg/60 p-4 text-center text-destructive-text"
        >
          <AlertCircleIcon aria-hidden="true" className="size-5 shrink-0" />
          <p className="text-sm font-medium">{t("comments.emoji.loadErrorTitle")}</p>
          <p className="text-xs opacity-90">{t("comments.emoji.loadErrorHint")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRetry}
            className="mt-1 border-destructive-border bg-background text-foreground hover:bg-muted"
          >
            <RefreshCwIcon aria-hidden="true" className="size-3.5" />
            <span>{t("common.actions.retry")}</span>
          </Button>
        </div>
      ) : (
        <EmojiPicker.Root
          key={retryKey}
          locale="vi"
          columns={8}
          resolveEmojiData={resolveEmojiData}
          onEmojiSelect={({ emoji }) => handleChoose(emoji)}
          className="flex h-72 flex-col gap-2 bg-popover text-popover-foreground"
        >
          <div className="flex items-center gap-1.5">
            <EmojiPicker.Search
              aria-label={t("comments.emoji.searchLabel")}
              placeholder={t("comments.emoji.searchPlaceholder")}
              className="h-8 w-full min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            />
            <EmojiPicker.SkinToneSelector
              aria-label={t("comments.emoji.skinToneLabel")}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-input bg-background text-base transition-colors hover:bg-accent focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          </div>

          <EmojiPicker.Viewport
            style={{ contain: "strict" }}
            className="relative h-62 w-full overflow-y-auto rounded-md border border-border/70 bg-background/40 p-1 outline-none"
          >
            <EmojiPicker.Loading className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
              <Spinner size="sm" label={t("comments.emoji.loading")} />
              <span>{t("comments.emoji.loading")}</span>
            </EmojiPicker.Loading>

            <EmojiPicker.Empty className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">
              {({ search }) =>
                search
                  ? t("comments.emoji.emptySearch", { query: search })
                  : t("comments.emoji.emptyDefault")
              }
            </EmojiPicker.Empty>

            <EmojiPicker.List
              className="select-none pb-1"
              components={{
                CategoryHeader: ({ category, ...props }) => (
                  <div
                    {...props}
                    className="bg-popover/95 px-2 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur-xs"
                  >
                    {category.label}
                  </div>
                ),
                Row: ({ children, ...props }) => (
                  <div {...props} className="flex items-center px-0.5">
                    {children}
                  </div>
                ),
                Emoji: ({ emoji, ...props }) => (
                  <button
                    type="button"
                    {...props}
                    className="flex size-8 items-center justify-center rounded-md text-lg transition-colors data-active:bg-accent hover:bg-accent"
                  >
                    {emoji.emoji}
                  </button>
                ),
              }}
            />
          </EmojiPicker.Viewport>
        </EmojiPicker.Root>
      )}
    </div>
  )
}
