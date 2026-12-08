"use client"

import * as React from "react"

import { InlineAlert, type InlineAlertVariant } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

export type ModerationReasonCode =
  | "NOVEL_DRAFT"
  | "CHAPTER_DRAFT"
  | "NOVEL_PENDING"
  | "CHAPTER_PENDING"
  | "NOVEL_REJECTED"
  | "CHAPTER_REJECTED"
  | "COMMENT_REJECTED"
  | "COMMENT_PENDING"
  | "COMMENT_FLAGGED"
  | "NOVEL_HIDDEN_BY_AUTHOR"
  | "NOVEL_DELETED"
  | "CHAPTER_DELETED"
  | "COMMENT_DELETED"
  | "NO_PUBLIC_CHAPTER"
  | "MATURE_ONLY"
  | "NOVEL_REVISION_PENDING"
  | "CHAPTER_REVISION_PENDING"
  | "NOT_AVAILABLE"

export interface ModerationNoticeProps {
  code: ModerationReasonCode
  reason?: string
  canAppeal?: boolean
  onAction?: () => void
  onAppeal?: () => void
  className?: string
}

const VARIANT_BY_CODE: Record<ModerationReasonCode, InlineAlertVariant> = {
  NOVEL_DRAFT: "info",
  CHAPTER_DRAFT: "info",
  NOVEL_PENDING: "warning",
  CHAPTER_PENDING: "warning",
  NOVEL_REJECTED: "error",
  CHAPTER_REJECTED: "error",
  COMMENT_REJECTED: "error",
  COMMENT_PENDING: "warning",
  COMMENT_FLAGGED: "warning",
  NOVEL_HIDDEN_BY_AUTHOR: "info",
  NOVEL_DELETED: "error",
  CHAPTER_DELETED: "error",
  COMMENT_DELETED: "error",
  NO_PUBLIC_CHAPTER: "warning",
  MATURE_ONLY: "warning",
  NOVEL_REVISION_PENDING: "info",
  CHAPTER_REVISION_PENDING: "info",
  NOT_AVAILABLE: "info",
}

const HAS_PRIMARY_ACTION = new Set<ModerationReasonCode>([
  "NOVEL_DRAFT",
  "CHAPTER_DRAFT",
  "NOVEL_PENDING",
  "CHAPTER_PENDING",
  "NOVEL_REJECTED",
  "CHAPTER_REJECTED",
  "COMMENT_REJECTED",
  "NOVEL_HIDDEN_BY_AUTHOR",
  "NOVEL_DELETED",
  "CHAPTER_DELETED",
  "COMMENT_DELETED",
  "NO_PUBLIC_CHAPTER",
  "NOVEL_REVISION_PENDING",
  "CHAPTER_REVISION_PENDING",
])

const HAS_APPEAL_ACTION = new Set<ModerationReasonCode>([
  "NOVEL_REJECTED",
  "CHAPTER_REJECTED",
  "COMMENT_REJECTED",
])

export function ModerationNotice({
  code,
  reason,
  canAppeal = false,
  onAction,
  onAppeal,
  className,
}: ModerationNoticeProps) {
  const message = t(`moderation.${code}.message`, {
    reason: reason ?? t("common.states.errorTitle"),
  })

  const showPrimary = HAS_PRIMARY_ACTION.has(code) && Boolean(onAction)
  const showAppeal =
    canAppeal && HAS_APPEAL_ACTION.has(code) && Boolean(onAppeal)

  const actionNode =
    showPrimary || showAppeal ? (
      <div className="flex flex-wrap gap-2">
        {showPrimary ? (
          <Button type="button" size="sm" variant="outline" onClick={onAction}>
            {t(`moderation.${code}.action`)}
          </Button>
        ) : null}
        {showAppeal ? (
          <Button type="button" size="sm" variant="secondary" onClick={onAppeal}>
            {t(`moderation.${code}.appealAction`)}
          </Button>
        ) : null}
      </div>
    ) : undefined

  return (
    <InlineAlert
      variant={VARIANT_BY_CODE[code]}
      description={message}
      action={actionNode}
      className={className}
    />
  )
}
