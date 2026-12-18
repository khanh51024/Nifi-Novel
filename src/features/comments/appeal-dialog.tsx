"use client"

import * as React from "react"

import { t } from "@/components/i18n/t"
import { ModerationAppealDialog } from "@/features/content-status/moderation-appeal-dialog"

export interface AppealDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  appealQueueId: string
  title?: string
  description?: string
  returnFocusToRef?: React.RefObject<HTMLElement | null>
  onAppealed: () => void
}

export function AppealDialog({
  open,
  onOpenChange,
  appealQueueId,
  title,
  description,
  returnFocusToRef,
  onAppealed,
}: AppealDialogProps) {
  return (
    <ModerationAppealDialog
      open={open}
      onOpenChange={onOpenChange}
      queueId={appealQueueId}
      title={title ?? t("comments.appeal.dialogTitle")}
      description={description ?? t("comments.appeal.dialogDesc")}
      messageLabel={t("comments.appeal.messageLabel")}
      messagePlaceholder={t("comments.appeal.messagePlaceholder")}
      messageHint={t("comments.appeal.messageHint")}
      requiredError={t("comments.appeal.requiredError")}
      tooLongError={t("comments.appeal.tooLongError")}
      submitLabel={t("comments.appeal.submitButton")}
      successToast={t("comments.appeal.successToast")}
      alreadySubmittedToast={t("comments.appealAlreadySubmitted")}
      returnFocusToRef={returnFocusToRef}
      onAppealed={onAppealed}
    />
  )
}
