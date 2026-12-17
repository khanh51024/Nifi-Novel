"use client"

import * as React from "react"
import Link from "next/link"
import { AlertCircleIcon, LogInIcon } from "lucide-react"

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
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Textarea } from "@/components/ui/textarea"
import { CommunityApiError } from "@/features/reports/problem"
import { submitReport } from "@/features/reports/reports-api"
import {
  reportReasonSchema,
  type ReportCreated,
  type ReportReason,
  type TargetType,
} from "@/lib/contracts/community"
import { reportInputSchema } from "@/lib/schemas/community"

export interface ReportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  targetType: TargetType
  targetId: string
  targetLabel?: string
  isAuthenticated: boolean
  returnTo?: string
  returnFocusToRef?: React.RefObject<HTMLElement | null>
  onReported?: (created: ReportCreated) => void
}

const MAX_DETAIL_LENGTH = 1000

/**
 * Shared violation report dialog (F15) used for comments, novels (UI-04),
 * chapters (UI-05), and ratings (P4-06).
 */
export function ReportDialog({
  open,
  onOpenChange,
  targetType,
  targetId,
  targetLabel,
  isAuthenticated,
  returnTo,
  returnFocusToRef,
  onReported,
}: ReportDialogProps) {
  const reasonErrorId = React.useId()
  const reasonLegendId = React.useId()
  const firstReasonRef = React.useRef<HTMLButtonElement>(null)
  const detailRef = React.useRef<HTMLTextAreaElement>(null)

  const [reason, setReason] = React.useState<ReportReason | "">("")
  const [detail, setDetail] = React.useState("")
  const [reasonError, setReasonError] = React.useState<string | null>(null)
  const [detailError, setDetailError] = React.useState<string | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const handleDialogOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setReason("")
        setDetail("")
        setReasonError(null)
        setDetailError(null)
        setSubmitError(null)
      }
      onOpenChange(nextOpen)
    },
    [onOpenChange]
  )

  const trimmedDetail = detail.trim()
  const detailLength = [...trimmedDetail].length

  const resolvedReturnTo =
    returnTo ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/")
  const signInHref = `/dang-nhap?next=${encodeURIComponent(resolvedReturnTo)}`

  const targetTypeLabel = t(`reports.targets.${targetType}`)
  const dialogDescription = targetLabel
    ? t("reports.dialogDescWithTarget", {
        target: targetTypeLabel,
        label: targetLabel,
      })
    : t("reports.dialogDesc", { target: targetTypeLabel })

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending) return

    let hasClientError = false
    if (!reason) {
      setReasonError(t("reports.reasonRequiredError"))
      hasClientError = true
    } else {
      setReasonError(null)
    }

    if (detailLength > MAX_DETAIL_LENGTH) {
      setDetailError(t("reports.detailTooLongError"))
      hasClientError = true
    } else {
      setDetailError(null)
    }

    if (hasClientError) {
      if (!reason) {
        firstReasonRef.current?.focus()
      } else if (detailLength > MAX_DETAIL_LENGTH) {
        detailRef.current?.focus()
      }
      return
    }

    const parsed = reportInputSchema.safeParse({
      targetType,
      targetId,
      reason,
      detail: trimmedDetail.length > 0 ? trimmedDetail : null,
    })

    if (!parsed.success) {
      setSubmitError(t("errors.VALIDATION_FAILED"))
      return
    }

    setSubmitError(null)
    setIsPending(true)

    try {
      const created = await submitReport(parsed.data)
      notify.success(t("reports.successToast"))
      onReported?.(created)
      handleDialogOpenChange(false)
    } catch (error) {
      if (error instanceof CommunityApiError) {
        setSubmitError(error.message)
        if (error.problem.status !== 409) {
          notify.error(error.message, {
            id: error.problem.code,
            requestId:
              error.problem.code === "INTERNAL"
                ? undefined
                : error.problem.requestId,
          })
        }
      } else {
        const fallback = t("reports.errorFallback")
        setSubmitError(fallback)
        notify.error(fallback)
      }
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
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
              <DialogTitle>{t("reports.guestTitle")}</DialogTitle>
              <DialogDescription>{t("reports.guestDesc")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleDialogOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button asChild variant="primary">
                <Link href={signInHref}>
                  <LogInIcon aria-hidden="true" className="size-4" />
                  <span>{t("reports.guestCta")}</span>
                </Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>{t("reports.dialogTitle")}</DialogTitle>
              <DialogDescription>{dialogDescription}</DialogDescription>
            </DialogHeader>

            {submitError ? (
              <InlineAlert variant="error" description={submitError} />
            ) : null}

            <fieldset
              aria-labelledby={reasonLegendId}
              aria-describedby={reasonError ? reasonErrorId : undefined}
              className="space-y-2.5"
            >
              <legend
                id={reasonLegendId}
                className="text-sm font-medium text-foreground"
              >
                <span>{t("reports.reasonLabel")}</span>{" "}
                <span className="font-normal text-muted-foreground">
                  {t("common.form.requiredMark")}
                </span>
              </legend>

              <RadioGroup
                value={reason}
                onValueChange={(value) => {
                  const next = reportReasonSchema.safeParse(value)
                  if (next.success) {
                    setReason(next.data)
                    if (reasonError) setReasonError(null)
                    if (submitError) setSubmitError(null)
                  }
                }}
                aria-invalid={Boolean(reasonError) || undefined}
                className="grid gap-2"
              >
                {reportReasonSchema.options.map((option, index) => {
                  const optionId = `report-reason-${targetType}-${option}`
                  return (
                    <Label
                      key={option}
                      htmlFor={optionId}
                      className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border bg-background/60 px-3 py-2 text-sm font-normal transition-colors hover:bg-muted/60 has-data-checked:border-primary has-data-checked:bg-accent/50"
                    >
                      <RadioGroupItem
                        ref={index === 0 ? firstReasonRef : undefined}
                        id={optionId}
                        value={option}
                        disabled={isPending}
                      />
                      <span className="flex-1 text-foreground">
                        {t(`reports.reasons.${option}`)}
                      </span>
                    </Label>
                  )
                })}
              </RadioGroup>

              {reasonError ? (
                <p
                  id={reasonErrorId}
                  role="alert"
                  className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
                >
                  <AlertCircleIcon
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0"
                  />
                  <span>{reasonError}</span>
                </p>
              ) : null}
            </fieldset>

            <FormField
              label={t("reports.detailLabel")}
              requirementHint="optional"
              hint={t("reports.detailHint")}
              error={detailError ?? undefined}
              counter={{ current: detailLength, max: MAX_DETAIL_LENGTH }}
            >
              <Textarea
                ref={detailRef}
                value={detail}
                onChange={(event) => {
                  setDetail(event.target.value)
                  if (detailError) setDetailError(null)
                  if (submitError) setSubmitError(null)
                }}
                placeholder={t("reports.detailPlaceholder")}
                rows={3}
                maxLength={1050}
                disabled={isPending}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => handleDialogOpenChange(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button type="submit" variant="primary" loading={isPending}>
                {t("reports.submitButton")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
