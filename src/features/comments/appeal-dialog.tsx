"use client"

import * as React from "react"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { appealModeration } from "@/features/comments/comments-api"
import { CommunityApiError } from "@/features/reports/problem"
import { appealInputSchema } from "@/lib/schemas/moderation"

const MAX_APPEAL_LENGTH = 1000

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
  const [message, setMessage] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setMessage("")
        setFieldError(null)
        setSubmitError(null)
      }
      onOpenChange(nextOpen)
    },
    [onOpenChange]
  )

  const trimmed = message.trim()
  const messageLength = [...trimmed].length

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending) return

    if (messageLength === 0) {
      setFieldError(t("comments.appeal.requiredError"))
      return
    }
    if (messageLength > MAX_APPEAL_LENGTH) {
      setFieldError(t("comments.appeal.tooLongError"))
      return
    }

    const parsed = appealInputSchema.safeParse({ message: trimmed })
    if (!parsed.success) {
      setFieldError(t("comments.appeal.requiredError"))
      return
    }

    setFieldError(null)
    setSubmitError(null)
    setIsPending(true)

    try {
      await appealModeration(appealQueueId, parsed.data)
      notify.success(t("comments.appeal.successToast"))
      onAppealed()
      handleOpenChange(false)
    } catch (error) {
      if (error instanceof CommunityApiError) {
        if (error.problem.status === 409) {
          onAppealed()
          notify.info(t("comments.appealAlreadySubmitted"), {
            id: "appeal-already-submitted",
          })
          handleOpenChange(false)
          return
        }
        setSubmitError(error.message)
        notify.error(error.message, { id: error.problem.code })
      } else {
        const fallback = t("comments.errors.appeal")
        setSubmitError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{title ?? t("comments.appeal.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {description ?? t("comments.appeal.dialogDesc")}
            </DialogDescription>
          </DialogHeader>

          {submitError ? (
            <InlineAlert variant="error" description={submitError} />
          ) : null}

          <FormField
            label={t("comments.appeal.messageLabel")}
            requirementHint="required"
            hint={t("comments.appeal.messageHint")}
            error={fieldError ?? undefined}
            counter={{ current: messageLength, max: MAX_APPEAL_LENGTH }}
          >
            <Textarea
              value={message}
              onChange={(event) => {
                setMessage(event.target.value)
                if (fieldError) setFieldError(null)
                if (submitError) setSubmitError(null)
              }}
              placeholder={t("comments.appeal.messagePlaceholder")}
              rows={4}
              maxLength={1050}
              disabled={isPending}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => handleOpenChange(false)}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button type="submit" variant="primary" loading={isPending}>
              {t("comments.appeal.submitButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
