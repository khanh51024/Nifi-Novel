"use client"

import "@/components/i18n/register-studio"

import * as React from "react"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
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
import { Textarea } from "@/components/ui/textarea"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import type { StudioTranslationFeedback } from "@/lib/contracts/glossary"
import { paragraphEditInputSchema } from "@/lib/contracts/translation"

export interface ParagraphEditDialogProps {
  feedback: StudioTranslationFeedback | null
  sourceLang: "en" | "zh" | "vi"
  onOpenChange: (open: boolean) => void
  onSaved: (
    feedback: StudioTranslationFeedback,
    updatedText: string
  ) => Promise<void> | void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

export function ParagraphEditDialog({
  feedback,
  sourceLang,
  onOpenChange,
  onSaved,
  returnFocusToRef,
}: ParagraphEditDialogProps) {
  return (
    <Dialog open={Boolean(feedback)} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        {feedback ? (
          <ParagraphEditForm
            key={feedback.id}
            feedback={feedback}
            sourceLang={sourceLang}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ParagraphEditForm({
  feedback,
  sourceLang,
  onClose,
  onSaved,
}: {
  feedback: StudioTranslationFeedback
  sourceLang: "en" | "zh" | "vi"
  onClose: () => void
  onSaved: (
    feedback: StudioTranslationFeedback,
    updatedText: string
  ) => Promise<void> | void
}) {
  const [text, setText] = React.useState(feedback.translatedParagraph ?? "")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const trimmed = text.trim()
  const textLength = [...trimmed].length

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending) return

    if (textLength === 0) {
      setFieldError(t("studio.feedback.editDialog.textRequiredError"))
      return
    }
    if (textLength > 5000) {
      setFieldError(t("studio.feedback.editDialog.textTooLongError"))
      return
    }

    const parsed = paragraphEditInputSchema.safeParse({ text: trimmed })
    if (!parsed.success) {
      setFieldError(t("studio.feedback.editDialog.textTooLongError"))
      return
    }

    setFieldError(null)
    setSubmitError(null)
    setIsPending(true)

    try {
      await studioRequest<void>(
        `/api/v1/translations/${encodeURIComponent(
          feedback.translationId
        )}/paragraphs/${feedback.paragraphIndex}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
          fallbackError: t("errors.UNKNOWN"),
        }
      )

      notify.success(
        t("studio.feedback.editDialog.successToast", {
          paragraph: formatNumber(feedback.paragraphIndex + 1),
        })
      )
      await onSaved(feedback, parsed.data.text)
      onClose()
    } catch (error) {
      if (error instanceof StudioApiError) {
        setSubmitError(error.message)
        notify.fromProblem(error.problem)
      } else {
        setSubmitError(t("errors.UNKNOWN"))
      }
    } finally {
      setIsPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{t("studio.feedback.editDialog.title")}</DialogTitle>
        <DialogDescription>
          {t("studio.feedback.editDialog.desc", {
            number: formatNumber(feedback.chapter.number),
            paragraph: formatNumber(feedback.paragraphIndex + 1),
          })}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("studio.feedback.originalLabel")}
        </p>
        <p
          lang={sourceLang}
          className="max-h-32 overflow-y-auto whitespace-pre-wrap text-muted-foreground"
        >
          {feedback.sourceParagraph ?? "—"}
        </p>
        <div className="border-t border-border pt-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("studio.feedback.messageLabel")}
          </p>
          <p className="whitespace-pre-wrap text-foreground">
            {feedback.message}
          </p>
        </div>
      </div>

      {submitError ? (
        <InlineAlert variant="error" description={submitError} />
      ) : null}

      <FormField
        label={t("studio.feedback.editDialog.textLabel")}
        requirementHint="required"
        error={fieldError ?? undefined}
        counter={{ current: textLength, max: 5000 }}
      >
        <Textarea
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            if (fieldError) setFieldError(null)
            if (submitError) setSubmitError(null)
          }}
          placeholder={t("studio.feedback.editDialog.textPlaceholder")}
          rows={6}
          maxLength={5100}
        />
      </FormField>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={onClose}
        >
          {t("common.actions.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={isPending}>
          {t("studio.feedback.editDialog.saveButton")}
        </Button>
      </DialogFooter>
    </form>
  )
}
