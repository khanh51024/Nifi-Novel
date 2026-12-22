"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon, ChevronUpIcon, GitCompareArrowsIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  computeParagraphDiff,
  type ParagraphDiffEntry,
} from "@/features/moderation/mod-paragraph-diff"
import type { ModTargetPreview } from "@/lib/contracts/moderation"

const REVISION_CONTENT_TRUNCATION_THRESHOLD = 20_000
const COLLAPSE_UNCHANGED_THRESHOLD = 4

type RevisionData = NonNullable<ModTargetPreview["revision"]>

function normalizeNullableText(value: string | null | undefined): string {
  return (value ?? "").trim()
}

function FieldDiffBlock({
  label,
  beforeValue,
  afterValue,
  multiline = false,
}: {
  label: string
  beforeValue: string | null
  afterValue: string | null
  multiline?: boolean
}) {
  const beforeNorm = normalizeNullableText(beforeValue)
  const afterNorm = normalizeNullableText(afterValue)
  const changed = beforeNorm !== afterNorm

  return (
    <div
      className="space-y-2 rounded-md border border-border/70 bg-background p-3"
      data-testid={`revision-field-${label}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">{label}</p>
        <Badge
          variant="outline"
          className={cn(
            "h-5 px-2 text-[11px] font-medium",
            changed
              ? "border-warning-border bg-warning-bg text-warning-text"
              : "border-border bg-muted text-muted-foreground"
          )}
        >
          {changed
            ? t("mod.preview.changedFieldBadge")
            : t("mod.preview.unchangedFieldBadge")}
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div
          className={cn(
            "min-w-0 space-y-1 rounded-md border p-2.5",
            changed
              ? "border-destructive-border bg-destructive-bg/50"
              : "border-border/60 bg-muted/20"
          )}
        >
          <p
            className={cn(
              "text-[11px] font-semibold",
              changed ? "text-destructive-text" : "text-muted-foreground"
            )}
          >
            {t("mod.preview.beforeLabel")}
          </p>
          <p
            className={cn(
              "break-words text-sm text-foreground",
              multiline && "whitespace-pre-wrap leading-relaxed",
              beforeNorm.length === 0 && "italic text-muted-foreground"
            )}
          >
            {beforeNorm.length > 0 ? beforeValue : t("mod.preview.noValue")}
          </p>
        </div>

        <div
          className={cn(
            "min-w-0 space-y-1 rounded-md border p-2.5",
            changed
              ? "border-success-border bg-success-bg/50"
              : "border-border/60 bg-muted/20"
          )}
        >
          <p
            className={cn(
              "text-[11px] font-semibold",
              changed ? "text-success-text" : "text-muted-foreground"
            )}
          >
            {t("mod.preview.afterLabel")}
          </p>
          <p
            className={cn(
              "break-words text-sm text-foreground",
              multiline && "whitespace-pre-wrap leading-relaxed",
              afterNorm.length === 0 && "italic text-muted-foreground"
            )}
          >
            {afterNorm.length > 0 ? afterValue : t("mod.preview.noValue")}
          </p>
        </div>
      </div>
    </div>
  )
}

function CoverDiffBlock({
  beforeUrl,
  afterUrl,
  title,
}: {
  beforeUrl: string | null
  afterUrl: string | null
  title: string
}) {
  const changed = (beforeUrl ?? null) !== (afterUrl ?? null)

  return (
    <div
      className="space-y-2 rounded-md border border-border/70 bg-background p-3"
      data-testid="revision-field-cover"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">
          {t("mod.preview.fieldCover")}
        </p>
        <Badge
          variant="outline"
          className={cn(
            "h-5 px-2 text-[11px] font-medium",
            changed
              ? "border-warning-border bg-warning-bg text-warning-text"
              : "border-border bg-muted text-muted-foreground"
          )}
        >
          {changed
            ? t("mod.preview.changedFieldBadge")
            : t("mod.preview.unchangedFieldBadge")}
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-2.5">
          <p className="text-[11px] font-semibold text-muted-foreground">
            {t("mod.preview.beforeLabel")}
          </p>
          {beforeUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element -- Short-lived signed URL from Storage cannot be routed through next/image. */
            <img
              src={beforeUrl}
              alt={`${t("mod.preview.beforeLabel")} — ${t("mod.preview.coverAlt", { title })}`}
              loading="lazy"
              decoding="async"
              className="h-36 w-24 rounded border border-border object-cover"
            />
          ) : (
            <p className="text-xs italic text-muted-foreground">
              {t("mod.preview.noCover")}
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-2.5">
          <p className="text-[11px] font-semibold text-muted-foreground">
            {t("mod.preview.afterLabel")}
          </p>
          {afterUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element -- Short-lived signed URL from Storage cannot be routed through next/image. */
            <img
              src={afterUrl}
              alt={`${t("mod.preview.afterLabel")} — ${t("mod.preview.coverAlt", { title })}`}
              loading="lazy"
              decoding="async"
              className="h-36 w-24 rounded border border-border object-cover"
            />
          ) : (
            <p className="text-xs italic text-muted-foreground">
              {t("mod.preview.noCover")}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function ParagraphDiffItem({ entry }: { entry: ParagraphDiffEntry }) {
  if (entry.kind === "equal") {
    return (
      <div className="rounded-md border border-border/50 bg-background px-3 py-2 text-sm leading-relaxed text-foreground">
        <p className="whitespace-pre-wrap break-words">{entry.text}</p>
      </div>
    )
  }

  if (entry.kind === "added") {
    return (
      <div
        data-diff-kind="added"
        className="space-y-1 rounded-md border border-success-border bg-success-bg/70 px-3 py-2"
      >
        <Badge
          variant="outline"
          className="h-5 border-success-border bg-success-bg px-1.5 text-[11px] font-semibold text-success-text"
        >
          {t("mod.preview.diffAdded")}
        </Badge>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
          {entry.text}
        </p>
      </div>
    )
  }

  if (entry.kind === "removed") {
    return (
      <div
        data-diff-kind="removed"
        className="space-y-1 rounded-md border border-destructive-border bg-destructive-bg/70 px-3 py-2"
      >
        <Badge
          variant="outline"
          className="h-5 border-destructive-border bg-destructive-bg px-1.5 text-[11px] font-semibold text-destructive-text"
        >
          {t("mod.preview.diffRemoved")}
        </Badge>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground line-through decoration-destructive-text/70">
          {entry.text}
        </p>
      </div>
    )
  }

  return (
    <div
      data-diff-kind="modified"
      className="space-y-2 rounded-md border border-warning-border bg-warning-bg/50 p-3"
    >
      <Badge
        variant="outline"
        className="h-5 border-warning-border bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-text"
      >
        {t("mod.preview.diffModified")}
      </Badge>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="min-w-0 space-y-1 rounded border border-destructive-border bg-destructive-bg/60 px-2.5 py-2">
          <p className="text-[11px] font-semibold text-destructive-text">
            {t("mod.preview.beforeLabel")}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
            {entry.before}
          </p>
        </div>
        <div className="min-w-0 space-y-1 rounded border border-success-border bg-success-bg/60 px-2.5 py-2">
          <p className="text-[11px] font-semibold text-success-text">
            {t("mod.preview.afterLabel")}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
            {entry.after}
          </p>
        </div>
      </div>
    </div>
  )
}

function ContentParagraphDiff({
  beforeContent,
  afterContent,
}: {
  beforeContent: string | null
  afterContent: string | null
}) {
  const [showAllUnchanged, setShowAllUnchanged] = React.useState(false)

  const diff = React.useMemo(
    () => computeParagraphDiff(beforeContent, afterContent),
    [beforeContent, afterContent]
  )

  const maybeTruncated = React.useMemo(() => {
    const beforeLen = beforeContent ? [...beforeContent].length : 0
    const afterLen = afterContent ? [...afterContent].length : 0
    return (
      beforeLen >= REVISION_CONTENT_TRUNCATION_THRESHOLD ||
      afterLen >= REVISION_CONTENT_TRUNCATION_THRESHOLD
    )
  }, [beforeContent, afterContent])

  const hasChanges =
    diff.fallback ||
    diff.stats.added > 0 ||
    diff.stats.removed > 0 ||
    diff.stats.modified > 0

  const canCollapseUnchanged =
    !diff.fallback &&
    hasChanges &&
    diff.stats.unchanged >= COLLAPSE_UNCHANGED_THRESHOLD

  const visibleEntries = React.useMemo(() => {
    if (!canCollapseUnchanged || showAllUnchanged) {
      return diff.entries
    }
    return diff.entries.filter((entry) => entry.kind !== "equal")
  }, [canCollapseUnchanged, diff.entries, showAllUnchanged])

  return (
    <div
      className="space-y-2.5 rounded-md border border-border/70 bg-background p-3"
      data-testid="revision-content-diff"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">
          {t("mod.preview.fieldContent")}
        </p>
        {!diff.fallback && hasChanges ? (
          <p className="text-xs font-medium text-muted-foreground tabular-nums">
            {t("mod.preview.diffSummary", {
              added: formatNumber(diff.stats.added),
              removed: formatNumber(diff.stats.removed),
              modified: formatNumber(diff.stats.modified),
            })}
          </p>
        ) : null}
      </div>

      {maybeTruncated ? (
        <InlineAlert
          variant="info"
          description={t("mod.preview.diffTruncatedNotice")}
        />
      ) : null}

      {diff.fallback ? (
        <div className="space-y-3">
          <InlineAlert
            variant="warning"
            description={t("mod.preview.diffFallbackNotice")}
          />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5 rounded-md border border-destructive-border bg-destructive-bg/40 p-2.5">
              <p className="text-xs font-semibold text-destructive-text">
                {t("mod.preview.beforeLabel")}
              </p>
              <div
                role="region"
                aria-label={`${t("mod.preview.fieldContent")} — ${t("mod.preview.beforeLabel")}`}
                tabIndex={0}
                className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"
              >
                {beforeContent || t("mod.preview.noValue")}
              </div>
            </div>
            <div className="space-y-1.5 rounded-md border border-success-border bg-success-bg/40 p-2.5">
              <p className="text-xs font-semibold text-success-text">
                {t("mod.preview.afterLabel")}
              </p>
              <div
                role="region"
                aria-label={`${t("mod.preview.fieldContent")} — ${t("mod.preview.afterLabel")}`}
                tabIndex={0}
                className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"
              >
                {afterContent || t("mod.preview.noValue")}
              </div>
            </div>
          </div>
        </div>
      ) : !hasChanges ? (
        <p className="text-xs italic text-muted-foreground">
          {t("mod.preview.diffNoChanges")}
        </p>
      ) : (
        <div className="space-y-2">
          {canCollapseUnchanged ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={() => setShowAllUnchanged((prev) => !prev)}
            >
              {showAllUnchanged ? (
                <>
                  <ChevronUpIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("mod.preview.diffHideUnchanged")}</span>
                </>
              ) : (
                <>
                  <ChevronDownIcon aria-hidden="true" className="size-3.5" />
                  <span>
                    {t("mod.preview.diffShowUnchanged", {
                      count: formatNumber(diff.stats.unchanged),
                    })}
                  </span>
                </>
              )}
            </Button>
          ) : null}

          <div
            role="region"
            aria-label={t("mod.preview.fieldContent")}
            tabIndex={0}
            className="max-h-96 space-y-2 overflow-y-auto pr-1"
          >
            {visibleEntries.map((entry, idx) => (
              <ParagraphDiffItem
                key={`${entry.kind}-${idx}`}
                entry={entry}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function ModRevisionDiff({
  revision,
  targetType,
  fallbackTitle,
}: {
  revision: RevisionData
  targetType: ModTargetPreview["targetType"]
  fallbackTitle: string
}) {
  const { before, after } = revision

  const showTitle =
    before.title !== null || after.title !== null
  const showDescription =
    targetType === "novel" ||
    before.description !== null ||
    after.description !== null
  const showCover =
    before.coverPreviewUrl !== null || after.coverPreviewUrl !== null
  const showContent =
    targetType === "chapter" ||
    before.content !== null ||
    after.content !== null

  const coverTitle = after.title ?? before.title ?? fallbackTitle

  return (
    <div
      className="space-y-3 rounded-lg border border-border/80 bg-muted/20 p-3"
      data-testid="mod-revision-diff"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <GitCompareArrowsIcon
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span>{t("mod.preview.revisionHeading")}</span>
      </p>

      {showTitle ? (
        <FieldDiffBlock
          label={t("mod.preview.fieldTitle")}
          beforeValue={before.title}
          afterValue={after.title}
        />
      ) : null}

      {showDescription ? (
        <FieldDiffBlock
          label={t("mod.preview.fieldDescription")}
          beforeValue={before.description}
          afterValue={after.description}
          multiline
        />
      ) : null}

      {showCover ? (
        <CoverDiffBlock
          beforeUrl={before.coverPreviewUrl}
          afterUrl={after.coverPreviewUrl}
          title={coverTitle}
        />
      ) : null}

      {showContent ? (
        <ContentParagraphDiff
          beforeContent={before.content}
          afterContent={after.content}
        />
      ) : null}
    </div>
  )
}
