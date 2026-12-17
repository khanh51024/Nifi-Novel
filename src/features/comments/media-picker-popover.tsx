"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { StickerIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { SearchInput } from "@/components/common/search-input"
import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  fetchStickers,
  shouldRetryCommunityQuery,
} from "@/features/comments/comments-api"
import {
  fetchGiphyGifs,
  GiphyUnavailableError,
  type GiphyGifOption,
} from "@/features/comments/giphy"
import { StickerImage } from "@/features/comments/sticker-image"
import { CommunityApiError } from "@/features/reports/problem"
import type { GifAttachment, Sticker } from "@/lib/contracts/community"

export interface MediaPickerPanelProps {
  activeTab: "gif" | "sticker"
  onTabChange: (tab: "gif" | "sticker") => void
  gifAvailable: boolean
  onGiphyUnavailable: () => void
  onSelectGif: (gif: GifAttachment) => void
  onSelectSticker: (sticker: Sticker) => void
}

function GiphyTabContent({
  onSelectGif,
  onUnavailable,
}: {
  onSelectGif: (gif: GifAttachment) => void
  onUnavailable: () => void
}) {
  const [searchQuery, setSearchQuery] = React.useState("")
  const reportedUnavailableRef = React.useRef(false)

  const { data, isPending, isError, error } = useQuery({
    queryKey: ["giphy-gifs", searchQuery],
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => fetchGiphyGifs({ query: searchQuery, signal }),
  })

  React.useEffect(() => {
    if (
      isError &&
      error instanceof GiphyUnavailableError &&
      !reportedUnavailableRef.current
    ) {
      reportedUnavailableRef.current = true
      onUnavailable()
    }
  }, [error, isError, onUnavailable])

  return (
    <div className="flex flex-col gap-2.5">
      <SearchInput
        onSearch={setSearchQuery}
        label={t("comments.gif.searchLabel")}
        placeholder={t("comments.gif.searchPlaceholder")}
        minChars={1}
        debounceMs={300}
      />

      <div className="h-60 overflow-y-auto rounded-lg border border-border/70 bg-background/40 p-1.5">
        {isPending ? (
          <div
            aria-label={t("comments.gif.loading")}
            className="grid grid-cols-2 gap-1.5"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-24 w-full rounded-md" />
            ))}
          </div>
        ) : data && data.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            {data.map((gif: GiphyGifOption) => (
              <button
                key={gif.id}
                type="button"
                onClick={() => onSelectGif(gif.attachment)}
                aria-label={t("comments.gif.selectAria", { title: gif.title })}
                className="group relative flex h-24 w-full items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted/40 transition-colors hover:border-primary focus-visible:border-primary"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY requires rendering original media*.giphy.com URLs without proxy rewriting. */}
                <img
                  src={gif.previewUrl}
                  alt={gif.title}
                  width={gif.previewWidth}
                  height={gif.previewHeight}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            title={t("comments.gif.emptyTitle")}
            description={
              searchQuery
                ? t("comments.gif.emptySearchDesc")
                : t("comments.gif.emptyDefaultDesc")
            }
            className="h-full border-none bg-transparent py-6"
          />
        )}
      </div>

      <p className="text-right text-[11px] font-medium tracking-wide text-muted-foreground">
        {t("comments.gif.poweredBy")}
      </p>
    </div>
  )
}

function StickerTabContent({
  onSelectSticker,
}: {
  onSelectSticker: (sticker: Sticker) => void
}) {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["comment-stickers"],
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: shouldRetryCommunityQuery,
    queryFn: ({ signal }) => fetchStickers(signal),
  })

  if (isPending) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs text-muted-foreground">
        <Spinner size="sm" label={t("comments.sticker.loading")} />
        <span>{t("comments.sticker.loading")}</span>
      </div>
    )
  }

  if (isError) {
    const problem = error instanceof CommunityApiError ? error.problem : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={error instanceof Error ? error.message : undefined}
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={() => {
          void refetch()
        }}
        className="py-6"
      />
    )
  }

  if (!data || data.packs.length === 0) {
    return (
      <EmptyState
        icon={<StickerIcon className="size-5" />}
        title={t("comments.sticker.emptyTitle")}
        description={t("comments.sticker.emptyDesc")}
        className="py-6"
      />
    )
  }

  return (
    <div className="h-64 space-y-4 overflow-y-auto pr-1">
      {data.packs.map((pack) => (
        <section
          key={pack.pack}
          aria-label={t("comments.sticker.packAria", { name: pack.pack })}
          className="space-y-2"
        >
          <h3 className="text-xs font-semibold text-muted-foreground">
            {pack.pack}
          </h3>
          <div className="grid grid-cols-4 gap-1.5">
            {pack.stickers.map((sticker) => (
              <button
                key={sticker.id}
                type="button"
                onClick={() => onSelectSticker(sticker)}
                aria-label={t("comments.sticker.selectAria", {
                  name: sticker.name,
                })}
                title={sticker.name}
                className="flex min-h-16 items-center justify-center rounded-lg border border-transparent p-1 transition-colors hover:border-border hover:bg-accent/60 focus-visible:border-ring"
              >
                <StickerImage sticker={sticker} size="sm" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function MediaPickerPanel({
  activeTab,
  onTabChange,
  gifAvailable,
  onGiphyUnavailable,
  onSelectGif,
  onSelectSticker,
}: MediaPickerPanelProps) {
  const effectiveTab = gifAvailable ? activeTab : "sticker"

  return (
    <div className="w-72 sm:w-80">
      {gifAvailable ? (
        <Tabs
          value={effectiveTab}
          onValueChange={(value) => {
            if (value === "gif" || value === "sticker") {
              onTabChange(value)
            }
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="gif">{t("comments.media.gifTab")}</TabsTrigger>
            <TabsTrigger value="sticker">
              {t("comments.media.stickerTab")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="gif" className="pt-2">
            <GiphyTabContent
              onSelectGif={onSelectGif}
              onUnavailable={onGiphyUnavailable}
            />
          </TabsContent>

          <TabsContent value="sticker" className="pt-2">
            <StickerTabContent onSelectSticker={onSelectSticker} />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">
            {t("comments.media.stickerTab")}
          </p>
          <StickerTabContent onSelectSticker={onSelectSticker} />
        </div>
      )}
    </div>
  )
}
