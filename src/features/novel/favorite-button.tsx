"use client"

import * as React from "react"
import Link from "next/link"
import { HeartIcon } from "lucide-react"
import { cn } from "cn"

import { notify, type ApiProblem } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { errorCodes, type ErrorCode } from "@/lib/contracts/errors"

export interface FavoriteButtonProps {
  novelId: string
  novelSlug: string
  initialFavorited: boolean
  initialFavoriteCount: number
  isAuthenticated: boolean
  onFavoriteCountChange?: (nextCount: number) => void
}

const KNOWN_CODES = new Set<string>(errorCodes)

async function parseFavoriteProblem(response: Response): Promise<ApiProblem> {
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined
  const retryAfterRaw = response.headers.get("Retry-After")
  const retryAfter =
    retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.ceil(Number(retryAfterRaw))
      : undefined

  try {
    const raw: unknown = await response.json()
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>
      const rawCode = typeof record.code === "string" ? record.code : ""
      if (KNOWN_CODES.has(rawCode)) {
        return {
          code: rawCode as ErrorCode,
          detail: typeof record.detail === "string" ? record.detail : undefined,
          retryAfter:
            typeof record.retryAfter === "number" ? record.retryAfter : retryAfter,
          requestId:
            typeof record.requestId === "string"
              ? record.requestId
              : headerRequestId,
        }
      }
    }
  } catch {
    // Non-JSON responses fall back to generic Vietnamese message below.
  }

  if (response.status === 401) return { code: "UNAUTHENTICATED", requestId: headerRequestId }
  if (response.status === 403) return { code: "FORBIDDEN", requestId: headerRequestId }
  if (response.status === 429) {
    return { code: "RATE_LIMITED", retryAfter, requestId: headerRequestId }
  }

  return {
    code: response.status >= 500 ? "INTERNAL" : "UNKNOWN",
    detail: t("novel.favoriteErrorFallback"),
    requestId: headerRequestId,
  }
}

export function FavoriteButton({
  novelId,
  novelSlug,
  initialFavorited,
  initialFavoriteCount,
  isAuthenticated,
  onFavoriteCountChange,
}: FavoriteButtonProps) {
  const [favorited, setFavorited] = React.useState(initialFavorited)
  const [count, setCount] = React.useState(initialFavoriteCount)
  const [isPending, setIsPending] = React.useState(false)

  if (!isAuthenticated) {
    const signInHref = `/dang-nhap?next=${encodeURIComponent(`/truyen/${novelSlug}`)}`
    return (
      <Button asChild variant="outline" size="lg">
        <Link href={signInHref}>
          <HeartIcon aria-hidden="true" className="size-4" />
          <span>{t("novel.favoriteAdd")}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            ({formatNumber(count)})
          </span>
        </Link>
      </Button>
    )
  }

  const handleToggle = async () => {
    if (isPending) return
    const prevFavorited = favorited
    const prevCount = count
    const nextFavorited = !prevFavorited
    const nextCount = Math.max(0, prevCount + (nextFavorited ? 1 : -1))

    setFavorited(nextFavorited)
    setCount(nextCount)
    onFavoriteCountChange?.(nextCount)
    setIsPending(true)

    try {
      const response = await fetch(
        `/api/v1/me/favorites/${encodeURIComponent(novelId)}`,
        {
          method: nextFavorited ? "PUT" : "DELETE",
          credentials: "same-origin",
          headers: nextFavorited
            ? { "Content-Type": "application/json" }
            : undefined,
          body: nextFavorited
            ? JSON.stringify({ notifyNewChapter: true })
            : undefined,
        }
      )

      if (!response.ok) {
        const problem = await parseFavoriteProblem(response)
        setFavorited(prevFavorited)
        setCount(prevCount)
        onFavoriteCountChange?.(prevCount)
        notify.fromProblem(problem)
        return
      }

      notify.success(
        nextFavorited
          ? t("novel.favoriteAddedToast")
          : t("novel.favoriteRemovedToast")
      )
    } catch {
      setFavorited(prevFavorited)
      setCount(prevCount)
      onFavoriteCountChange?.(prevCount)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Button
      type="button"
      variant={favorited ? "secondary" : "outline"}
      size="lg"
      aria-pressed={favorited}
      loading={isPending}
      onClick={() => {
        void handleToggle()
      }}
    >
      <HeartIcon
        aria-hidden="true"
        className={cn(
          "size-4",
          favorited && "fill-current text-destructive-text"
        )}
      />
      <span>
        {favorited ? t("novel.favoriteAdded") : t("novel.favoriteAdd")}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        ({formatNumber(count)})
      </span>
    </Button>
  )
}
