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
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Textarea } from "@/components/ui/textarea"
import { getSafeNextPath } from "@/features/auth/api"
import { ModApiError } from "@/features/moderation/mod-api"
import {
  ADMIN_BAN_DAY_OPTIONS,
  computeModerationUntilIso,
  formatModDateTime,
  MODERATOR_BAN_CAP_DAYS,
  MODERATOR_BAN_DAY_OPTIONS,
  MODERATOR_MUTE_CAP_DAYS,
  MUTE_DAY_OPTIONS,
} from "@/features/moderation/mod-format"

const MAX_REASON_LENGTH = 500

export type ModUserActionKind = "warn" | "mute" | "ban"

export type ModUserActionPayload =
  | { kind: "warn"; message: string }
  | { kind: "mute"; until: string; reason: string }
  | { kind: "ban"; until: string | null; reason: string }

export interface ModUserActionDialogProps {
  open: boolean
  kind: ModUserActionKind | null
  userId: string
  displayName: string
  isAdmin: boolean
  nextPath?: string
  isSubmitting: boolean
  error: ModApiError | Error | null
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: ModUserActionPayload) => Promise<void> | void
}

function ModUserActionForm({
  kind,
  userId,
  displayName,
  isAdmin,
  nextPath,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: {
  kind: ModUserActionKind
  userId: string
  displayName: string
  isAdmin: boolean
  nextPath?: string
  isSubmitting: boolean
  error: ModApiError | Error | null
  onCancel: () => void
  onSubmit: (payload: ModUserActionPayload) => Promise<void> | void
}) {
  const [selectedDuration, setSelectedDuration] = React.useState<string>(
    kind === "mute" ? "3" : "1"
  )
  const [text, setText] = React.useState("")
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  )

  const trimmed = text.trim()
  const charCount = [...trimmed].length
  const isOverLimit = charCount > MAX_REASON_LENGTH
  const isMfaError = error instanceof ModApiError && error.isMfaRequired
  const safeNextPath = getSafeNextPath(nextPath, `/mod/nguoi-dung/${userId}`)
  const mfaHref = `/xac-minh-mfa?next=${encodeURIComponent(safeNextPath)}`

  const durationOptions: Array<{ value: string; label: string }> =
    kind === "mute"
      ? MUTE_DAY_OPTIONS.map((days) => ({
          value: String(days),
          label: t("mod.user.durationDays", { days: formatNumber(days) }),
        }))
      : kind === "ban"
        ? [
            ...(isAdmin
              ? ADMIN_BAN_DAY_OPTIONS
              : MODERATOR_BAN_DAY_OPTIONS
            ).map((days) => ({
              value: String(days),
              label: t("mod.user.durationDays", { days: formatNumber(days) }),
            })),
            ...(isAdmin
              ? [
                  {
                    value: "permanent",
                    label: t("mod.user.durationPermanent"),
                  },
                ]
              : []),
          ]
        : []

  const selectedLabel =
    durationOptions.find((option) => option.value === selectedDuration)
      ?.label ?? ""

  const previewUntil =
    kind === "mute"
      ? computeModerationUntilIso(Number(selectedDuration), {
          capDays: MODERATOR_MUTE_CAP_DAYS,
        })
      : kind === "ban" && selectedDuration !== "permanent"
        ? computeModerationUntilIso(Number(selectedDuration), {
            capDays: isAdmin ? undefined : MODERATOR_BAN_CAP_DAYS,
          })
        : null

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    if (trimmed.length === 0) {
      setValidationError(t("mod.user.actionDialog.reasonRequiredError"))
      return
    }
    if (isOverLimit) {
      setValidationError(t("mod.user.actionDialog.reasonTooLongError"))
      return
    }

    setValidationError(null)

    if (kind === "warn") {
      void onSubmit({ kind: "warn", message: trimmed })
      return
    }

    if (kind === "mute") {
      const days = Number(selectedDuration)
      const until = computeModerationUntilIso(days, {
        capDays: MODERATOR_MUTE_CAP_DAYS,
      })
      void onSubmit({ kind: "mute", until, reason: trimmed })
      return
    }

    if (selectedDuration === "permanent" && isAdmin) {
      void onSubmit({ kind: "ban", until: null, reason: trimmed })
      return
    }

    const days = Number(selectedDuration)
    const until = computeModerationUntilIso(days, {
      capDays: isAdmin ? undefined : MODERATOR_BAN_CAP_DAYS,
    })
    void onSubmit({ kind: "ban", until, reason: trimmed })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {durationOptions.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">
            {t("mod.user.actionDialog.durationLabel")}
          </legend>
          <RadioGroup
            value={selectedDuration}
            onValueChange={setSelectedDuration}
            disabled={isSubmitting}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {durationOptions.map((option) => {
              const optionId = `mod-duration-${kind}-${option.value}`
              return (
                <Label
                  key={option.value}
                  htmlFor={optionId}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    selectedDuration === option.value
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted"
                  )}
                >
                  <RadioGroupItem id={optionId} value={option.value} />
                  <span>{option.label}</span>
                </Label>
              )
            })}
          </RadioGroup>
        </fieldset>
      ) : null}

      <FormField
        label={
          kind === "warn"
            ? t("mod.user.actionDialog.messageLabel")
            : t("mod.user.actionDialog.reasonLabel")
        }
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
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            if (validationError) setValidationError(null)
          }}
          placeholder={
            kind === "warn"
              ? t("mod.user.actionDialog.messagePlaceholder")
              : t("mod.user.actionDialog.reasonPlaceholder")
          }
          rows={4}
          disabled={isSubmitting}
          className={cn(
            "min-h-24 bg-background",
            isOverLimit && "border-destructive-border"
          )}
        />
      </FormField>

      {kind !== "warn" ? (
        <div className="space-y-1 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
          <p className="font-semibold text-foreground">
            {t("mod.user.actionDialog.summaryLine", {
              name: displayName,
              duration: selectedLabel,
            })}
          </p>
          <p className="text-muted-foreground">
            {previewUntil
              ? t("mod.user.actionDialog.summaryUntil", {
                  until: formatModDateTime(previewUntil),
                })
              : t("mod.user.actionDialog.summaryPermanent")}
          </p>
        </div>
      ) : null}

      {error ? (
        <InlineAlert
          variant={isMfaError ? "warning" : "error"}
          description={error.message}
          action={
            isMfaError ? (
              <Button asChild size="sm" variant="outline">
                <Link href={mfaHref} prefetch={false}>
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
          variant={kind === "ban" ? "destructive" : "primary"}
          loading={isSubmitting}
        >
          {kind === "warn"
            ? t("mod.user.actionDialog.confirmWarn")
            : kind === "mute"
              ? t("mod.user.actionDialog.confirmMute")
              : t("mod.user.actionDialog.confirmBan")}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ModUserActionDialog({
  open,
  kind,
  userId,
  displayName,
  isAdmin,
  nextPath,
  isSubmitting,
  error,
  onOpenChange,
  onSubmit,
}: ModUserActionDialogProps) {
  if (!kind) return null

  const title =
    kind === "warn"
      ? t("mod.user.actionDialog.warnTitle", { name: displayName })
      : kind === "mute"
        ? t("mod.user.actionDialog.muteTitle", { name: displayName })
        : t("mod.user.actionDialog.banTitle", { name: displayName })

  const description =
    kind === "warn"
      ? t("mod.user.actionDialog.warnDesc", { name: displayName })
      : kind === "mute"
        ? t("mod.user.actionDialog.muteDesc", { name: displayName })
        : isAdmin
          ? t("mod.user.actionDialog.banDescAdmin", { name: displayName })
          : t("mod.user.actionDialog.banDescMod", { name: displayName })

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isSubmitting) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {open ? (
          <ModUserActionForm
            key={`${userId}-${kind}`}
            kind={kind}
            userId={userId}
            displayName={displayName}
            isAdmin={isAdmin}
            nextPath={nextPath}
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
