"use client"

import * as React from "react"
import { cn } from "cn"

import type { Sticker } from "@/lib/contracts/community"

export interface StickerImageProps {
  sticker: Sticker
  size?: "sm" | "md" | "lg"
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<StickerImageProps["size"]>, string> = {
  sm: "size-12",
  md: "size-16",
  lg: "size-24",
}

const SIZE_PIXELS: Record<NonNullable<StickerImageProps["size"]>, number> = {
  sm: 48,
  md: 64,
  lg: 96,
}

/**
 * Renders a system sticker image with fixed dimensions (no CLS) and gracefully
 * falls back to showing the sticker's localized name when the URL is empty or
 * the image fails to load.
 */
export function StickerImage({
  sticker,
  size = "md",
  className,
}: StickerImageProps) {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  const trimmedUrl = sticker.url.trim()
  const hasError = trimmedUrl.length === 0 || failedUrl === trimmedUrl
  const dimension = SIZE_PIXELS[size]

  if (hasError) {
    return (
      <span
        role="img"
        aria-label={sticker.name}
        className={cn(
          "inline-flex items-center justify-center rounded-lg border border-border bg-muted/80 px-2 py-1.5 text-center text-xs font-medium text-foreground select-none",
          SIZE_CLASSES[size],
          className
        )}
      >
        <span className="line-clamp-3 break-words">{sticker.name}</span>
      </span>
    )
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element -- Sticker storage paths may point to local/public buckets and require onError text fallback. */
    <img
      src={trimmedUrl}
      alt={sticker.name}
      width={dimension}
      height={dimension}
      loading="lazy"
      decoding="async"
      onError={() => setFailedUrl(trimmedUrl)}
      className={cn("object-contain", SIZE_CLASSES[size], className)}
    />
  )
}
