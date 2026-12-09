"use client"

import * as React from "react"
import Image from "next/image"
import { cn } from "cn"

import { t } from "@/components/i18n/t"
import coverFallback from "@/features/catalog/cover-fallback.svg"

export interface NovelCoverProps {
  coverUrl: string | null
  title: string
  sizes?: string
  preload?: boolean
  className?: string
}

export function NovelCover({
  coverUrl,
  title,
  sizes = "96px",
  preload = false,
  className,
}: NovelCoverProps) {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  const effectiveUrl =
    coverUrl && failedUrl !== coverUrl ? coverUrl : null

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-md border border-border/70 bg-muted",
        className
      )}
    >
      {effectiveUrl ? (
        <Image
          src={effectiveUrl}
          alt={t("catalog.coverAlt", { title })}
          fill
          sizes={sizes}
          preload={preload}
          unoptimized={effectiveUrl.startsWith("data:")}
          onError={() => setFailedUrl(effectiveUrl)}
          className="object-cover"
        />
      ) : (
        <Image
          src={coverFallback}
          alt={t("catalog.coverFallbackAlt", { title })}
          fill
          sizes={sizes}
          className="object-cover"
        />
      )}
    </div>
  )
}
