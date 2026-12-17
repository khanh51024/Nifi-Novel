"use client"

import * as React from "react"
import { BellIcon, Loader2Icon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  NotificationsApiError,
  saveNotificationPrefs,
} from "@/features/notifications/notifications-api"
import {
  notificationPrefsSchema,
  type NotificationPrefs,
} from "@/lib/contracts/notifications"
import type { UserSettings } from "@/lib/contracts/library"

const NOTIFICATION_PREF_OPTIONS: ReadonlyArray<{
  key: keyof NotificationPrefs
  labelKey:
    | "settings.notify.newChapterLabel"
    | "settings.notify.commentReplyLabel"
    | "settings.notify.commentReactionLabel"
    | "settings.notify.novelCommentLabel"
  hintKey:
    | "settings.notify.newChapterHint"
    | "settings.notify.commentReplyHint"
    | "settings.notify.commentReactionHint"
    | "settings.notify.novelCommentHint"
}> = [
  {
    key: "newChapter",
    labelKey: "settings.notify.newChapterLabel",
    hintKey: "settings.notify.newChapterHint",
  },
  {
    key: "commentReply",
    labelKey: "settings.notify.commentReplyLabel",
    hintKey: "settings.notify.commentReplyHint",
  },
  {
    key: "commentReaction",
    labelKey: "settings.notify.commentReactionLabel",
    hintKey: "settings.notify.commentReactionHint",
  },
  {
    key: "novelComment",
    labelKey: "settings.notify.novelCommentLabel",
    hintKey: "settings.notify.novelCommentHint",
  },
]

export interface NotificationSettingsTabProps {
  initialSettings: UserSettings
}

export function NotificationSettingsTab({
  initialSettings,
}: NotificationSettingsTabProps) {
  const baseId = React.useId()
  const [prefs, setPrefs] = React.useState<NotificationPrefs>(() =>
    notificationPrefsSchema.parse(initialSettings.notify)
  )
  const [isSaving, setIsSaving] = React.useState(false)
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const requestSeqRef = React.useRef(0)

  const handleToggle = async (
    key: keyof NotificationPrefs,
    checked: boolean
  ) => {
    const previous = prefs
    const next: NotificationPrefs = {
      ...prefs,
      [key]: checked,
    }
    const seq = ++requestSeqRef.current

    setPrefs(next)
    setSaveError(null)
    setIsSaving(true)

    try {
      const saved = await saveNotificationPrefs({
        reader: initialSettings.reader,
        voice: initialSettings.voice,
        notify: next,
      })
      if (seq === requestSeqRef.current) {
        setPrefs(saved)
        notify.success(t("settings.notify.savedToast"), {
          id: "notify-prefs-saved",
        })
      }
    } catch (error) {
      if (seq === requestSeqRef.current) {
        setPrefs(previous)
        const message =
          error instanceof NotificationsApiError
            ? error.message
            : t("settings.notify.errorFallback")
        setSaveError(message)
        notify.error(message, { id: "notify-prefs-error" })
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setIsSaving(false)
      }
    }
  }

  return (
    <section className="max-w-2xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t("settings.notify.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("settings.notify.description")}
          </p>
        </div>

        {isSaving ? (
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Loader2Icon aria-hidden="true" className="size-3.5 animate-spin" />
            <span>{t("settings.notify.savingLabel")}</span>
          </div>
        ) : null}
      </div>

      {saveError ? (
        <InlineAlert variant="error" description={saveError} />
      ) : null}

      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {NOTIFICATION_PREF_OPTIONS.map((option) => {
          const switchId = `${baseId}-${option.key}`
          const hintId = `${baseId}-${option.key}-hint`
          return (
            <div
              key={option.key}
              className="flex items-start justify-between gap-4 p-4 sm:p-5"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <Label
                  htmlFor={switchId}
                  className="cursor-pointer text-sm font-medium text-foreground sm:text-base"
                >
                  {t(option.labelKey)}
                </Label>
                <p id={hintId} className="text-xs text-muted-foreground sm:text-sm">
                  {t(option.hintKey)}
                </p>
              </div>

              <Switch
                id={switchId}
                checked={prefs[option.key]}
                aria-describedby={hintId}
                disabled={isSaving}
                onCheckedChange={(checked) => {
                  void handleToggle(option.key, checked)
                }}
              />
            </div>
          )
        })}
      </div>

      <InlineAlert
        variant="info"
        description={
          <span className="inline-flex items-start gap-2">
            <BellIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{t("settings.notify.systemNotice")}</span>
          </span>
        }
      />
    </section>
  )
}
