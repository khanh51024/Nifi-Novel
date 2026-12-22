"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { ShieldAlertIcon } from "lucide-react"
import { cn } from "cn"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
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
import { ModApiError } from "@/features/moderation/mod-api"
import type { ModReport } from "@/lib/contracts/moderation"

const MAX_NOTE_LENGTH = 500

export interface ModReportDecisionDialogProps {
  open: boolean
  report: ModReport | null
  action: "dismiss" | "uphold"
  isSubmitting: boolean
  error: ModApiError | Error | null
  onOpenChange: (open: boolean) => void
  onSubmit: (note: string | null) => Promise<void> | void
}

function ModReportDecisionForm({
  action,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: {
  action: "dismiss" | "uphold"
  isSubmitting: boolean
  error: ModApiError | Error | null
  onCancel: () => void
  onSubmit: (note: string | null) => Promise<void> | void
}) {
  const [note, setNote] = React.useState("")
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  )

  const trimmed = note.trim()
  const charCount = [...trimmed].length
  const isOverLimit = charCount > MAX_NOTE_LENGTH
  const isDismiss = action === "dismiss"
  const isMfaError = error instanceof ModApiError && error.isMfaRequired

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    if (isOverLimit) {
      setValidationError(t("mod.reports.decisionDialog.noteTooLongError"))
      return
    }

    setValidationError(null)
    void onSubmit(trimmed.length > 0 ? trimmed : null)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <FormField
        label={t("mod.reports.decisionDialog.noteLabel")}
        error={validationError ?? undefined}
        hint={t("common.form.charsRemaining", {
          remaining: formatNumber(Math.max(0, MAX_NOTE_LENGTH - charCount)),
          max: formatNumber(MAX_NOTE_LENGTH),
        })}
      >
        <Textarea
          value={note}
          onChange={(event) => {
            setNote(event.target.value)
            if (validationError) setValidationError(null)
          }}
          placeholder={t("mod.reports.decisionDialog.notePlaceholder")}
          rows={4}
          disabled={isSubmitting}
          className={cn(
            "min-h-24 bg-background",
            isOverLimit && "border-destructive-border"
          )}
        />
      </FormField>

      {error ? (
        <InlineAlert
          variant={isMfaError ? "warning" : "error"}
          description={error.message}
          action={
            isMfaError ? (
              <Button asChild size="sm" variant="outline">
                <Link
                  href="/xac-minh-mfa?next=%2Fmod%2Fbao-cao"
                  prefetch={false}
                >
                  <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("mod.layout.mfaCta")}</span>
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          {t("common.actions.cancel")}
        </Button>
        <Button
          type="submit"
          variant={isDismiss ? "secondary" : "destructive"}
          loading={isSubmitting}
        >
          {isDismiss
            ? t("mod.reports.decisionDialog.confirmDismiss")
            : t("mod.reports.decisionDialog.confirmUphold")}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ModReportDecisionDialog({
  open,
  report,
  action,
  isSubmitting,
  error,
  onOpenChange,
  onSubmit,
}: ModReportDecisionDialogProps) {
  const isDismiss = action === "dismiss"

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isSubmitting) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isDismiss
              ? t("mod.reports.decisionDialog.dismissTitle")
              : t("mod.reports.decisionDialog.upholdTitle")}
          </DialogTitle>
          <DialogDescription>
            {isDismiss
              ? t("mod.reports.decisionDialog.dismissDesc")
              : t("mod.reports.decisionDialog.upholdDesc")}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <ModReportDecisionForm
            key={`${report?.id ?? "none"}-${action}`}
            action={action}
            isSubmitting={isSubmitting}
            error={error}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
