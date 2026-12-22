"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import Link from "next/link"
import { ShieldAlertIcon } from "lucide-react"
import { cn } from "cn"

import { Banner } from "@/components/common/banner"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { TextInput } from "@/components/common/text-input"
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
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AdminApiError } from "@/features/admin/shared/admin-api"
import {
  getDefaultVietnamDatetimeLocal,
  isoToVietnamDatetimeLocal,
  vietnamDatetimeLocalToIsoUtc,
} from "@/features/admin/shared/admin-datetime"
import type {
  Announcement,
  AnnouncementLevel,
} from "@/lib/contracts/notifications"
import type { AnnouncementInput } from "@/lib/schemas/admin"

const MAX_TITLE_LENGTH = 200
const MAX_BODY_LENGTH = 2000
const NEXT_PATH = "/admin/thong-bao"

export interface AdminAnnouncementDialogProps {
  open: boolean
  mode: "create" | "edit"
  initialAnnouncement: Announcement | null
  isSubmitting: boolean
  serverError: AdminApiError | Error | null
  onOpenChange: (open: boolean) => void
  onSubmit: (input: AnnouncementInput) => void
}

interface FormErrors {
  title?: string
  body?: string
  startsAt?: string
  endsAt?: string
}

function AnnouncementForm({
  mode,
  initialAnnouncement,
  isSubmitting,
  serverError,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit"
  initialAnnouncement: Announcement | null
  isSubmitting: boolean
  serverError: AdminApiError | Error | null
  onCancel: () => void
  onSubmit: (input: AnnouncementInput) => void
}) {
  const [title, setTitle] = React.useState(initialAnnouncement?.title ?? "")
  const [body, setBody] = React.useState(initialAnnouncement?.body ?? "")
  const [level, setLevel] = React.useState<AnnouncementLevel>(
    initialAnnouncement?.level ?? "info"
  )
  const [startsAtLocal, setStartsAtLocal] = React.useState(() =>
    initialAnnouncement
      ? isoToVietnamDatetimeLocal(initialAnnouncement.startsAt)
      : getDefaultVietnamDatetimeLocal(0)
  )
  const [endsAtLocal, setEndsAtLocal] = React.useState(() =>
    initialAnnouncement?.endsAt
      ? isoToVietnamDatetimeLocal(initialAnnouncement.endsAt)
      : ""
  )
  const [errors, setErrors] = React.useState<FormErrors>({})

  const trimmedTitle = title.trim()
  const trimmedBody = body.trim()
  const titleLength = [...trimmedTitle].length
  const bodyLength = [...trimmedBody].length

  const isMfaError =
    serverError instanceof AdminApiError && serverError.isMfaRequired

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const nextErrors: FormErrors = {}

    if (titleLength === 0) {
      nextErrors.title = t("admin.announcements.validation.titleRequired")
    } else if (titleLength > MAX_TITLE_LENGTH) {
      nextErrors.title = t("admin.announcements.validation.titleTooLong")
    }

    if (bodyLength > MAX_BODY_LENGTH) {
      nextErrors.body = t("admin.announcements.validation.bodyTooLong")
    }

    const startsAtIso = vietnamDatetimeLocalToIsoUtc(startsAtLocal)
    if (!startsAtIso) {
      nextErrors.startsAt = t("admin.announcements.validation.startsAtRequired")
    }

    let endsAtIso: string | null = null
    if (endsAtLocal.trim().length > 0) {
      endsAtIso = vietnamDatetimeLocalToIsoUtc(endsAtLocal)
      if (!endsAtIso) {
        nextErrors.endsAt = t("admin.announcements.validation.endsAtInvalid")
      } else if (
        startsAtIso &&
        Date.parse(endsAtIso) <= Date.parse(startsAtIso)
      ) {
        nextErrors.endsAt = t(
          "admin.announcements.validation.endsAtBeforeStart"
        )
      }
    }

    if (Object.keys(nextErrors).length > 0 || !startsAtIso) {
      setErrors(nextErrors)
      return
    }

    setErrors({})
    onSubmit({
      title: trimmedTitle,
      body: trimmedBody.length > 0 ? trimmedBody : null,
      level,
      startsAt: startsAtIso,
      endsAt: endsAtIso,
    })
  }

  const previewTitle =
    trimmedTitle.length > 0
      ? trimmedTitle
      : t("admin.announcements.form.previewPlaceholder")

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <FormField
        label={t("admin.announcements.form.titleLabel")}
        required
        error={errors.title}
        counter={{ current: titleLength, max: MAX_TITLE_LENGTH }}
      >
        <TextInput
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
          }}
          placeholder={t("admin.announcements.form.titlePlaceholder")}
          disabled={isSubmitting}
          className={cn(errors.title && "border-destructive-border")}
        />
      </FormField>

      <FormField
        label={t("admin.announcements.form.bodyLabel")}
        requirementHint="optional"
        hint={t("admin.announcements.form.bodyHint")}
        error={errors.body}
        counter={{ current: bodyLength, max: MAX_BODY_LENGTH }}
      >
        <Textarea
          value={body}
          onChange={(event) => {
            setBody(event.target.value)
            if (errors.body) setErrors((prev) => ({ ...prev, body: undefined }))
          }}
          placeholder={t("admin.announcements.form.bodyPlaceholder")}
          rows={3}
          disabled={isSubmitting}
          className={cn(
            "min-h-20 bg-background",
            errors.body && "border-destructive-border"
          )}
        />
      </FormField>

      <FormField
        label={t("admin.announcements.form.levelLabel")}
        htmlFor="admin-announcement-level"
        required
      >
        <Select
          value={level}
          onValueChange={(value) => setLevel(value as AnnouncementLevel)}
          disabled={isSubmitting}
        >
          <SelectTrigger
            id="admin-announcement-level"
            className="min-h-9 w-full bg-background sm:w-56"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="info">
              {t("admin.announcements.levelInfo")}
            </SelectItem>
            <SelectItem value="warning">
              {t("admin.announcements.levelWarning")}
            </SelectItem>
          </SelectContent>
        </Select>
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={t("admin.announcements.form.startsAtLabel")}
          required
          error={errors.startsAt}
        >
          <Input
            type="datetime-local"
            value={startsAtLocal}
            onChange={(event) => {
              setStartsAtLocal(event.target.value)
              if (errors.startsAt || errors.endsAt) {
                setErrors((prev) => ({
                  ...prev,
                  startsAt: undefined,
                  endsAt: undefined,
                }))
              }
            }}
            disabled={isSubmitting}
            className={cn(
              "min-h-9 bg-background",
              errors.startsAt && "border-destructive-border"
            )}
          />
        </FormField>

        <FormField
          label={t("admin.announcements.form.endsAtLabel")}
          requirementHint="optional"
          hint={t("admin.announcements.form.endsAtHint")}
          error={errors.endsAt}
        >
          <Input
            type="datetime-local"
            value={endsAtLocal}
            onChange={(event) => {
              setEndsAtLocal(event.target.value)
              if (errors.endsAt) {
                setErrors((prev) => ({ ...prev, endsAt: undefined }))
              }
            }}
            disabled={isSubmitting}
            className={cn(
              "min-h-9 bg-background",
              errors.endsAt && "border-destructive-border"
            )}
          />
        </FormField>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">
          {t("admin.announcements.form.previewLabel")}
        </p>
        <div className="overflow-hidden rounded-lg border border-border">
          <Banner
            variant={level}
            title={trimmedBody.length > 0 ? previewTitle : undefined}
            message={trimmedBody.length > 0 ? trimmedBody : previewTitle}
            className="border-b-0"
          />
        </div>
      </div>

      {serverError ? (
        <InlineAlert
          variant={isMfaError ? "warning" : "error"}
          description={serverError.message}
          action={
            isMfaError ? (
              <Button asChild size="sm" variant="outline">
                <Link
                  href={`/xac-minh-mfa?next=${encodeURIComponent(NEXT_PATH)}`}
                  prefetch={false}
                >
                  <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("admin.layout.mfaCta")}</span>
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
        <Button type="submit" variant="primary" loading={isSubmitting}>
          {mode === "create"
            ? t("admin.announcements.form.submitCreate")
            : t("admin.announcements.form.submitEdit")}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function AdminAnnouncementDialog({
  open,
  mode,
  initialAnnouncement,
  isSubmitting,
  serverError,
  onOpenChange,
  onSubmit,
}: AdminAnnouncementDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isSubmitting) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "create"
              ? t("admin.announcements.form.createTitle")
              : t("admin.announcements.form.editTitle")}
          </DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? t("admin.announcements.form.createDesc")
              : t("admin.announcements.form.editDesc")}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <AnnouncementForm
            key={`${mode}-${initialAnnouncement?.id ?? "new"}`}
            mode={mode}
            initialAnnouncement={initialAnnouncement}
            isSubmitting={isSubmitting}
            serverError={serverError}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
