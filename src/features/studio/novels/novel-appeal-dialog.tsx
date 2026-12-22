"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ScaleIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { contentStatusQueryKeys } from "@/features/content-status/content-status-api"
import { ModerationAppealDialog } from "@/features/content-status/moderation-appeal-dialog"

import { studioNovelsQueryKeys } from "./studio-novels-api"

export interface NovelAppealActionProps {
  novelId: string
  novelTitle: string
  queueId: string
  canAppeal: boolean
  onAppealed?: () => void
  className?: string
}

export function NovelAppealAction({
  novelId,
  novelTitle,
  queueId,
  canAppeal,
  onAppealed,
  className,
}: NovelAppealActionProps) {
  const queryClient = useQueryClient()
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const [open, setOpen] = React.useState(false)
  const [submittedLocally, setSubmittedLocally] = React.useState(false)

  if (!canAppeal || submittedLocally) {
    if (submittedLocally) {
      return (
        <span className="inline-flex items-center text-xs font-medium text-muted-foreground">
          {t("studio.novels.card.appealedLabel")}
        </span>
      )
    }
    return null
  }

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        size="sm"
        variant="outline"
        className={className}
        onClick={() => setOpen(true)}
      >
        <ScaleIcon aria-hidden="true" className="size-3.5" />
        <span>{t("studio.novels.card.appealButton")}</span>
      </Button>

      <ModerationAppealDialog
        open={open}
        onOpenChange={setOpen}
        queueId={queueId}
        title={t("studio.novels.appeal.dialogTitle")}
        description={t("studio.novels.appeal.dialogDesc", {
          title: novelTitle,
        })}
        messageLabel={t("studio.novels.appeal.messageLabel")}
        messagePlaceholder={t("studio.novels.appeal.messagePlaceholder")}
        messageHint={t("studio.novels.appeal.messageHint")}
        requiredError={t("studio.novels.appeal.messageRequired")}
        tooLongError={t("studio.novels.appeal.messageTooLong")}
        submitLabel={t("studio.novels.appeal.submitButton")}
        successToast={t("studio.novels.appeal.successToast", {
          title: novelTitle,
        })}
        returnFocusToRef={triggerRef}
        onAppealed={async () => {
          setSubmittedLocally(true)
          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: studioNovelsQueryKeys.all,
            }),
            queryClient.invalidateQueries({
              queryKey: studioNovelsQueryKeys.detail(novelId),
            }),
            queryClient.invalidateQueries({
              queryKey: contentStatusQueryKeys.detail("novel", novelId),
            }),
          ])
          onAppealed?.()
        }}
      />
    </>
  )
}
