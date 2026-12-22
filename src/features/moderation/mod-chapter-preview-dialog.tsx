"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { ExternalLinkIcon, ShieldAlertIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { StatusBadge } from "@/components/common/status-badge"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import {
  fetchModChapterPreview,
  ModApiError,
  shouldRetryModQuery,
} from "@/features/moderation/mod-api"

const MAX_PREVIEW_CODE_POINTS = 20_000

export interface ModChapterPreviewTarget {
  id: string
  number: number
  title: string | null
  novelSlug?: string | null
}

function truncateCodePoints(
  text: string,
  maxCodePoints: number
): { text: string; truncated: boolean } {
  if (text.length <= maxCodePoints) {
    return { text, truncated: false }
  }
  const codePoints = [...text]
  if (codePoints.length <= maxCodePoints) {
    return { text, truncated: false }
  }
  return {
    text: codePoints.slice(0, maxCodePoints).join(""),
    truncated: true,
  }
}

export function ModChapterPreviewDialog({
  open,
  chapter,
  onOpenChange,
}: {
  open: boolean
  chapter: ModChapterPreviewTarget | null
  onOpenChange: (open: boolean) => void
}) {
  const chapterQuery = useQuery({
    queryKey: ["mod", "chapter-preview", chapter?.id ?? null],
    enabled: open && Boolean(chapter?.id),
    queryFn: ({ signal }) => fetchModChapterPreview(chapter!.id, signal),
    retry: shouldRetryModQuery,
  })

  const previewContent = React.useMemo(() => {
    const raw = chapterQuery.data?.content
    if (!raw) return { text: "", truncated: false }
    return truncateCodePoints(raw, MAX_PREVIEW_CODE_POINTS)
  }, [chapterQuery.data?.content])

  const queryError = chapterQuery.error
  const isMfaError =
    queryError instanceof ModApiError && queryError.isMfaRequired

  const resolvedTitle =
    chapterQuery.data?.title ?? chapter?.title ?? null
  const resolvedNumber = chapterQuery.data?.number ?? chapter?.number ?? 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-words pr-8">
            {t("mod.preview.chapterPreviewTitle", {
              number: formatNumber(resolvedNumber),
            })}
            {resolvedTitle ? ` — ${resolvedTitle}` : ""}
          </DialogTitle>
          <DialogDescription>
            {t("mod.preview.chapterPreviewDesc")}
          </DialogDescription>
        </DialogHeader>

        {chapterQuery.isLoading ? (
          <div
            className="space-y-2 py-2"
            aria-label={t("mod.preview.chapterPreviewLoading")}
          >
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ) : queryError ? (
          <InlineAlert
            variant={isMfaError ? "warning" : "error"}
            description={
              queryError instanceof Error
                ? queryError.message
                : t("mod.errors.loadChapterPreview")
            }
            action={
              isMfaError ? (
                <Button asChild size="sm" variant="outline">
                  <Link href="/xac-minh-mfa?next=%2Fmod" prefetch={false}>
                    <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("mod.layout.mfaCta")}</span>
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : chapterQuery.data ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-2">
                {chapterQuery.data.state !== "flagged" ? (
                  <StatusBadge status={chapterQuery.data.state} />
                ) : null}
                <span className="tabular-nums">
                  {t("mod.preview.chapterCharCount", {
                    count: formatNumber(chapterQuery.data.charCount),
                  })}
                </span>
              </div>

              {chapter?.novelSlug && chapterQuery.data.state === "approved" ? (
                <Link
                  href={`/truyen/${chapter.novelSlug}/chuong-${chapterQuery.data.number}`}
                  className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                >
                  <span>{t("mod.preview.chapterOpenPublic")}</span>
                  <ExternalLinkIcon aria-hidden="true" className="size-3" />
                </Link>
              ) : null}
            </div>

            {previewContent.truncated ? (
              <InlineAlert
                variant="info"
                description={t("mod.preview.chapterTruncatedNotice")}
              />
            ) : null}

            {previewContent.text.length > 0 ? (
              <div
                role="region"
                aria-label={t("mod.preview.fieldContent")}
                tabIndex={0}
                className="max-h-[55vh] overflow-y-auto rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
                  {previewContent.text}
                </p>
              </div>
            ) : (
              <p className="text-sm italic text-muted-foreground">
                {t("mod.preview.chapterPreviewEmpty")}
              </p>
            )}
          </div>
        ) : null}

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  )
}
