"use client"

import Link from "next/link"
import { BookOpenIcon, ExternalLinkIcon, FlagIcon, StickerIcon, Trash2Icon, UserIcon } from "lucide-react"

import { StatusBadge } from "@/components/common/status-badge"
import { t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  getInitials,
  getTargetTypeLabel,
} from "@/features/moderation/mod-format"
import type { ModTargetPreview } from "@/lib/contracts/moderation"

export function ModTargetPreviewCard({
  target,
}: {
  target: ModTargetPreview
}) {
  const targetLabel = getTargetTypeLabel(target.targetType)
  const hasMediaOrText =
    Boolean(target.title) ||
    Boolean(target.excerpt) ||
    Boolean(target.gif) ||
    Boolean(target.sticker)

  return (
    <div className="space-y-3 rounded-lg border border-border/80 bg-muted/25 p-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="secondary" className="h-6 px-2.5 text-xs font-medium">
          {targetLabel}
        </Badge>

        {target.moderationStatus === "flagged" ? (
          <Badge
            variant="outline"
            className="h-6 gap-1 border-warning-border bg-warning-bg px-2.5 text-xs font-medium text-warning-text"
          >
            <FlagIcon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.preview.statusFlagged")}</span>
          </Badge>
        ) : target.moderationStatus ? (
          <StatusBadge status={target.moderationStatus} />
        ) : null}

        {target.isDeleted ? (
          <Badge
            variant="outline"
            className="h-6 gap-1 border-destructive-border bg-destructive-bg px-2.5 text-xs font-medium text-destructive-text"
          >
            <Trash2Icon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.preview.deletedNotice")}</span>
          </Badge>
        ) : null}
      </div>

      {target.novel ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <BookOpenIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="break-words font-medium text-foreground">
              {t("mod.preview.novelContext", { title: target.novel.title })}
            </span>
          </span>
          {target.chapter ? (
            <span className="text-muted-foreground">
              · {t("mod.preview.chapterContext", { number: target.chapter.number })}
            </span>
          ) : null}
          <Link
            href={`/truyen/${target.novel.slug}`}
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            <span>{t("mod.preview.openNovel")}</span>
            <ExternalLinkIcon aria-hidden="true" className="size-3" />
          </Link>
        </div>
      ) : null}

      {target.title ? (
        <p className="break-words text-sm font-semibold text-foreground">
          {target.title}
        </p>
      ) : null}

      {target.isDeleted ? (
        <p className="text-sm italic text-muted-foreground">
          {t("mod.preview.deletedNotice")}
        </p>
      ) : !hasMediaOrText ? (
        <p className="text-sm italic text-muted-foreground">
          {t("mod.preview.noExcerpt")}
        </p>
      ) : null}

      {target.excerpt ? (
        <p className="whitespace-pre-wrap break-words rounded-md border border-border/60 bg-background px-3 py-2 text-sm leading-relaxed text-foreground">
          {target.excerpt}
        </p>
      ) : null}

      {target.gif ? (
        <div className="space-y-1">
          {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY requires serving media*.giphy.com URLs unchanged. */}
          <img
            src={target.gif.url}
            alt={t("mod.preview.gifAlt")}
            width={target.gif.width}
            height={target.gif.height}
            loading="lazy"
            decoding="async"
            className="max-h-56 w-auto rounded-lg border border-border object-contain"
          />
          <p className="text-[11px] text-muted-foreground">
            {t("comments.gif.poweredBy")}
          </p>
        </div>
      ) : null}

      {target.sticker ? (
        <div className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-md border border-border/60 bg-background px-3 py-2 text-xs">
          <StickerIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="break-words font-medium text-foreground">
            {t("mod.preview.stickerLabel", { name: target.sticker.name })}
          </span>
          <span className="text-muted-foreground">({target.sticker.pack})</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
        {target.author ? (
          <div className="flex min-w-0 items-center gap-2">
            <Avatar className="size-6 shrink-0">
              {target.author.avatarUrl ? (
                <AvatarImage
                  src={target.author.avatarUrl}
                  alt={target.author.displayName}
                />
              ) : null}
              <AvatarFallback className="text-[10px]">
                {getInitials(target.author.displayName)}
              </AvatarFallback>
            </Avatar>
            <span className="text-muted-foreground">
              {t("mod.preview.authorLabel")}:
            </span>
            <Link
              href={`/mod/nguoi-dung/${target.author.id}`}
              className="truncate font-medium text-primary underline-offset-4 hover:underline"
            >
              {target.author.displayName} (@{target.author.username})
            </Link>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <UserIcon aria-hidden="true" className="size-3.5" />
            <span>{t("mod.preview.unknownAuthor")}</span>
          </span>
        )}

        {target.author ? (
          <Link
            href={`/mod/nguoi-dung/${target.author.id}`}
            className="inline-flex min-h-7 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("mod.preview.viewUserHistory")}
          </Link>
        ) : null}
      </div>
    </div>
  )
}
