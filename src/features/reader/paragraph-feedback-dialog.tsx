"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronLeftIcon, ChevronRightIcon, LogInIcon } from "lucide-react"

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
  formatTranslationProblem,
  parseReaderProblem,
} from "@/features/reader/reader-api"
import { useChapterSession } from "@/features/reader/reader-session-store"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import { feedbackCreateInputSchema } from "@/lib/contracts/translation"

export interface ParagraphFeedbackDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  novelSlug: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  chapterId: string
  chapterNumber: number
  translationId: string | null
  paragraphIndex: number
  totalParagraphs: number
  onChangeParagraphIndex: (nextIndex: number) => void
  getOriginalParagraph: (index: number) => string
  getTranslatedParagraph: (index: number) => string | null
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

/**
 * Dialog (UI-27) allowing authenticated readers to inspect original + translated text
 * of a paragraph and submit a 1–500 character translation feedback report.
 */
export function ParagraphFeedbackDialog({
  open,
  onOpenChange,
  novelSlug,
  sourceLang,
  chapterId,
  chapterNumber,
  translationId,
  paragraphIndex,
  totalParagraphs,
  onChangeParagraphIndex,
  getOriginalParagraph,
  getTranslatedParagraph,
  returnFocusToRef,
}: ParagraphFeedbackDialogProps) {
  const { isAuthenticated } = useChapterSession(chapterId)

  const [message, setMessage] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)
  const idempotencyKeyRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (open) {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = crypto.randomUUID()
      }
    } else {
      idempotencyKeyRef.current = null
    }
  }, [open])

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        idempotencyKeyRef.current = null
        setMessage("")
        setFieldError(null)
        setSubmitError(null)
      }
      onOpenChange(nextOpen)
    },
    [onOpenChange]
  )

  const safeIndex = Math.max(
    0,
    Math.min(Math.max(0, totalParagraphs - 1), paragraphIndex)
  )
  const originalText = getOriginalParagraph(safeIndex)
  const translatedText = getTranslatedParagraph(safeIndex)
  const trimmedMessage = message.trim()
  const messageLength = [...trimmedMessage].length

  const signInHref = `/dang-nhap?next=${encodeURIComponent(
    `/truyen/${novelSlug}/chuong-${chapterNumber}`
  )}`

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending || !translationId) return

    if (messageLength === 0) {
      setFieldError(t("reader.feedback.messageRequiredError"))
      return
    }
    if (messageLength > 500) {
      setFieldError(t("reader.feedback.messageTooLongError"))
      return
    }

    const validated = feedbackCreateInputSchema.safeParse({
      paragraphIndex: safeIndex,
      message: trimmedMessage,
    })
    if (!validated.success) {
      setFieldError(t("reader.feedback.messageTooLongError"))
      return
    }

    const idempotencyKey =
      idempotencyKeyRef.current ??
      (idempotencyKeyRef.current = crypto.randomUUID())

    setFieldError(null)
    setSubmitError(null)
    setIsPending(true)

    try {
      const response = await fetch(
        `/api/v1/translations/${encodeURIComponent(translationId)}/feedback`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(validated.data),
        }
      )

      if (!response.ok) {
        const problem = await parseReaderProblem(
          response,
          t("reader.feedback.errorFallback")
        )
        const msg = formatTranslationProblem(problem)
        setSubmitError(msg)
        notify.fromProblem(problem)
        return
      }

      notify.success(
        t("reader.feedback.successToast", {
          number: formatNumber(safeIndex + 1),
        })
      )
      handleOpenChange(false)
    } catch {
      const msg = t("errors.NETWORK")
      setSubmitError(msg)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        {!isAuthenticated ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("reader.feedback.guestTitle")}</DialogTitle>
              <DialogDescription>
                {t("reader.feedback.guestDesc")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button asChild variant="primary">
                <Link href={signInHref}>
                  <LogInIcon aria-hidden="true" className="size-4" />
                  <span>{t("reader.feedback.guestCta")}</span>
                </Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("reader.feedback.dialogTitle")}</DialogTitle>
              <DialogDescription>
                {t("reader.feedback.dialogDesc")}
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-primary">
                {t("reader.feedback.paragraphLabel", {
                  number: formatNumber(safeIndex + 1),
                })}
              </p>

              {totalParagraphs > 1 ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label={t("reader.feedback.prevParagraph")}
                    disabled={safeIndex <= 0 || isPending}
                    onClick={() => onChangeParagraphIndex(safeIndex - 1)}
                  >
                    <ChevronLeftIcon aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label={t("reader.feedback.nextParagraph")}
                    disabled={safeIndex >= totalParagraphs - 1 || isPending}
                    onClick={() => onChangeParagraphIndex(safeIndex + 1)}
                  >
                    <ChevronRightIcon aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("reader.feedback.originalLabel")}
                </p>
                <p
                  lang={sourceLang}
                  className="max-h-28 overflow-y-auto whitespace-pre-wrap text-muted-foreground"
                >
                  {originalText}
                </p>
              </div>

              <div className="space-y-1 border-t border-border pt-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("reader.feedback.translationLabel")}
                </p>
                <p
                  lang="vi"
                  className="max-h-28 overflow-y-auto whitespace-pre-wrap text-foreground"
                >
                  {translatedText ?? t("reader.feedback.missingTranslationNote")}
                </p>
              </div>
            </div>

            {submitError ? (
              <InlineAlert variant="error" description={submitError} />
            ) : null}

            <FormField
              label={t("reader.feedback.messageLabel")}
              requirementHint="required"
              hint={t("reader.feedback.messageHint")}
              error={fieldError ?? undefined}
              counter={{ current: messageLength, max: 500 }}
            >
              <Textarea
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value)
                  if (fieldError) setFieldError(null)
                  if (submitError) setSubmitError(null)
                }}
                placeholder={t("reader.feedback.messagePlaceholder")}
                rows={4}
                maxLength={520}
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
              <Button
                type="submit"
                variant="primary"
                loading={isPending}
                disabled={!translationId || translatedText === null}
              >
                {t("reader.feedback.submitButton")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
