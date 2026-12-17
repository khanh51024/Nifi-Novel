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

/**
 * Renders a system sticker WebP image and gracefully falls back to showing
 * the sticker's localized name when the image fails to load (e.g. local storage).
 */
export function StickerImage({
  sticker,
  size = "md",
  className,
}: StickerImageProps) {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  const hasError = failedUrl === sticker.url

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
      src={sticker.url}
      alt={sticker.name}
      loading="lazy"
      decoding="async"
      onError={() => setFailedUrl(sticker.url)}
      className={cn("object-contain", SIZE_CLASSES[size], className)}
    />
  )
}
