"use client"

import * as React from "react"
import { useMutation } from "@tanstack/react-query"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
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
import { appealInputSchema } from "@/lib/schemas/moderation"

import {
  StudioNovelsApiError,
  submitModerationAppeal,
} from "./content-status-api"

const MAX_APPEAL_LENGTH = 1000

export interface ModerationAppealDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  queueId: string
  title?: string
  description?: string
  messageLabel?: string
  messagePlaceholder?: string
  messageHint?: string
  requiredError?: string
  tooLongError?: string
  submitLabel?: string
  successToast?: string
  alreadySubmittedToast?: string
  returnFocusToRef?: React.RefObject<HTMLElement | null>
  onAppealed: () => void | Promise<void>
}

export function ModerationAppealDialog({
  open,
  onOpenChange,
  queueId,
  title,
  description,
  messageLabel,
  messagePlaceholder,
  messageHint,
  requiredError,
  tooLongError,
  submitLabel,
  successToast,
  alreadySubmittedToast,
  returnFocusToRef,
  onAppealed,
}: ModerationAppealDialogProps) {
  const [message, setMessage] = React.useState("")
  const [touched, setTouched] = React.useState(false)
  const [fieldError, setFieldError] = React.useState<string | undefined>(
    undefined
  )
  const [submitError, setSubmitError] = React.useState<string | undefined>(
    undefined
  )

  const resolvedRequiredError =
    requiredError ?? t("contentStatus.appeal.requiredError")
  const resolvedTooLongError =
    tooLongError ?? t("contentStatus.appeal.tooLongError")

  const validateMessage = React.useCallback(
    (raw: string): string | undefined => {
      const trimmed = raw.trim()
      const length = [...trimmed].length
      if (length === 0) {
        return resolvedRequiredError
      }
      if (length > MAX_APPEAL_LENGTH) {
        return resolvedTooLongError
      }
      const parsed = appealInputSchema.safeParse({ message: trimmed })
      if (!parsed.success) {
        return resolvedRequiredError
      }
      return undefined
    },
    [resolvedRequiredError, resolvedTooLongError]
  )

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setMessage("")
        setTouched(false)
        setFieldError(undefined)
        setSubmitError(undefined)
      }
      onOpenChange(nextOpen)
    },
    [onOpenChange]
  )

  const appealMutation = useMutation({
    mutationFn: (trimmedMessage: string) =>
      submitModerationAppeal(queueId, { message: trimmedMessage }),
    onSuccess: async () => {
      notify.success(successToast ?? t("contentStatus.appeal.successToast"))
      await onAppealed()
      handleOpenChange(false)
    },
    onError: async (err) => {
      if (err instanceof StudioNovelsApiError) {
        if (err.status === 409) {
          notify.info(
            alreadySubmittedToast ?? t("contentStatus.appeal.alreadySubmitted"),
            { id: "appeal-already-submitted" }
          )
          await onAppealed()
          handleOpenChange(false)
          return
        }
        setSubmitError(err.message)
        notify.error(err.message, {
          id: err.problem.code,
          requestId: err.problem.requestId,
        })
      } else {
        const fallback = t("comments.errors.appeal")
        setSubmitError(fallback)
        notify.error(fallback)
      }
    },
  })

  const messageLength = [...message.trim()].length

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (appealMutation.isPending) return

    setTouched(true)
    setSubmitError(undefined)
    const validationError = validateMessage(message)
    setFieldError(validationError)
    if (validationError) {
      return
    }
    appealMutation.mutate(message.trim())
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
            <DialogTitle>
              {title ?? t("contentStatus.appeal.dialogTitle")}
            </DialogTitle>
            <DialogDescription>
              {description ?? t("contentStatus.appeal.dialogDesc")}
            </DialogDescription>
          </DialogHeader>

          {submitError ? (
            <InlineAlert variant="error" description={submitError} />
          ) : null}

          <FormField
            label={messageLabel ?? t("contentStatus.appeal.messageLabel")}
            required
            hint={messageHint ?? t("contentStatus.appeal.messageHint")}
            error={fieldError}
            counter={{ current: messageLength, max: MAX_APPEAL_LENGTH }}
          >
            <Textarea
              value={message}
              rows={4}
              maxLength={1200}
              disabled={appealMutation.isPending}
              placeholder={
                messagePlaceholder ??
                t("contentStatus.appeal.messagePlaceholder")
              }
              onChange={(event) => {
                const nextValue = event.target.value
                setMessage(nextValue)
                if (submitError) setSubmitError(undefined)
                if (touched || fieldError) {
                  setFieldError(validateMessage(nextValue))
                }
              }}
              onBlur={() => {
                setTouched(true)
                setFieldError(validateMessage(message))
              }}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={appealMutation.isPending}
              onClick={() => handleOpenChange(false)}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={appealMutation.isPending}
              className="min-w-32"
            >
              {appealMutation.isPending ? (
                <>
                  <Spinner size="sm" />
                  <span>{t("common.actions.loading")}</span>
                </>
              ) : (
                (submitLabel ?? t("contentStatus.appeal.submitButton"))
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
