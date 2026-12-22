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

const MAX_REASON_LENGTH = 500

export interface ModCommentVisibilityDialogProps {
  open: boolean
  commentId: string | null
  visible: boolean
  isSubmitting: boolean
  error: ModApiError | Error | null
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string) => Promise<void> | void
}

function ModCommentVisibilityForm({
  visible,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: {
  visible: boolean
  isSubmitting: boolean
  error: ModApiError | Error | null
  onCancel: () => void
  onSubmit: (reason: string) => Promise<void> | void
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

    if (trimmed.length === 0) {
      setValidationError(
        t("mod.reports.visibilityDialog.reasonRequiredError")
      )
      return
    }
    if (isOverLimit) {
      setValidationError(
        t("mod.reports.visibilityDialog.reasonTooLongError")
      )
      return
    }

    setValidationError(null)
    void onSubmit(trimmed)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <FormField
        label={t("mod.reports.visibilityDialog.reasonLabel")}
        required
        error={validationError ?? undefined}
        hint={t("common.form.charsRemaining", {
          remaining: formatNumber(
            Math.max(0, MAX_REASON_LENGTH - charCount)
          ),
          max: formatNumber(MAX_REASON_LENGTH),
        })}
      >
        <Textarea
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            if (validationError) setValidationError(null)
          }}
          placeholder={t("mod.reports.visibilityDialog.reasonPlaceholder")}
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
          variant={visible ? "primary" : "destructive"}
          loading={isSubmitting}
        >
          {visible
            ? t("mod.reports.visibilityDialog.confirmShow")
            : t("mod.reports.visibilityDialog.confirmHide")}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ModCommentVisibilityDialog({
  open,
  commentId,
  visible,
  isSubmitting,
  error,
  onOpenChange,
  onSubmit,
}: ModCommentVisibilityDialogProps) {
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
            {visible
              ? t("mod.reports.visibilityDialog.showTitle")
              : t("mod.reports.visibilityDialog.hideTitle")}
          </DialogTitle>
          <DialogDescription>
            {visible
              ? t("mod.reports.visibilityDialog.showDesc")
              : t("mod.reports.visibilityDialog.hideDesc")}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <ModCommentVisibilityForm
            key={`${commentId ?? "none"}-${visible ? "show" : "hide"}`}
            visible={visible}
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
