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
import type { QueueItem } from "@/lib/contracts/moderation"

const MAX_REASON_LENGTH = 500

export interface ModQueueDecisionDialogProps {
  open: boolean
  item: QueueItem | null
  approve: boolean
  isSubmitting: boolean
  error: ModApiError | Error | null
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string | null) => Promise<void> | void
}

function ModQueueDecisionForm({
  approve,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: {
  approve: boolean
  isSubmitting: boolean
  error: ModApiError | Error | null
  onCancel: () => void
  onSubmit: (reason: string | null) => Promise<void> | void
}) {
  const [reason, setReason] = React.useState("")
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  )

  const trimmed = reason.trim()
  const charCount = [...trimmed].length
  const isOverLimit = charCount > MAX_REASON_LENGTH
  const isMfaError = error instanceof ModApiError && error.isMfaRequired

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    if (!approve && trimmed.length === 0) {
      setValidationError(t("mod.queue.dialog.reasonRequiredError"))
      return
    }
    if (isOverLimit) {
      setValidationError(t("mod.queue.dialog.reasonTooLongError"))
      return
    }

    setValidationError(null)
    void onSubmit(trimmed.length > 0 ? trimmed : null)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <FormField
        label={
          approve
            ? t("mod.queue.dialog.reasonOptionalLabel")
            : t("mod.queue.dialog.reasonLabel")
        }
        required={!approve}
        error={validationError ?? undefined}
        hint={t("common.form.charsRemaining", {
          remaining: formatNumber(Math.max(0, MAX_REASON_LENGTH - charCount)),
          max: formatNumber(MAX_REASON_LENGTH),
        })}
      >
        <Textarea
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            if (validationError) setValidationError(null)
          }}
          placeholder={
            approve
              ? t("mod.queue.dialog.reasonOptionalPlaceholder")
              : t("mod.queue.dialog.reasonRequiredPlaceholder")
          }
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
                <Link href="/xac-minh-mfa?next=%2Fmod" prefetch={false}>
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
          variant={approve ? "primary" : "destructive"}
          loading={isSubmitting}
        >
          {approve
            ? t("mod.queue.dialog.confirmApprove")
            : t("mod.queue.dialog.confirmReject")}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ModQueueDecisionDialog({
  open,
  item,
  approve,
  isSubmitting,
  error,
  onOpenChange,
  onSubmit,
}: ModQueueDecisionDialogProps) {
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
            {approve
              ? t("mod.queue.dialog.approveTitle")
              : t("mod.queue.dialog.rejectTitle")}
          </DialogTitle>
          <DialogDescription>
            {approve
              ? t("mod.queue.dialog.approveDesc")
              : t("mod.queue.dialog.rejectDesc")}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <ModQueueDecisionForm
            key={`${item?.id ?? "none"}-${approve ? "approve" : "reject"}`}
            approve={approve}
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
