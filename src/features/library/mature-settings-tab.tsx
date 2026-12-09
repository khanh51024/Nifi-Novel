"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ShieldAlertIcon } from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { parseLibraryProblem } from "@/features/library/library-api"

export interface MatureSettingsTabProps {
  initialShowMature: boolean
}

export function MatureSettingsTab({
  initialShowMature,
}: MatureSettingsTabProps) {
  const router = useRouter()
  const switchId = React.useId()
  const hintId = React.useId()

  const [showMature, setShowMature] = React.useState(initialShowMature)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)

  const persistShowMature = async (
    nextValue: boolean,
    options: { ageConfirmed: boolean }
  ) => {
    const previous = showMature
    setPending(true)
    setShowMature(nextValue)

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      }
      if (nextValue && options.ageConfirmed) {
        headers["X-Age-Confirmed"] = "true"
      }

      const response = await fetch("/api/v1/me/settings", {
        method: "PUT",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({ showMature: nextValue }),
      })

      if (!response.ok) {
        setShowMature(previous)
        const problem = await parseLibraryProblem(
          response,
          t("settings.mature.errorFallback")
        )
        notify.fromProblem(problem)
        return
      }

      setConfirmOpen(false)
      notify.success(
        t(
          nextValue
            ? "settings.mature.enabledToast"
            : "settings.mature.disabledToast"
        )
      )
      router.refresh()
    } catch {
      setShowMature(previous)
      notify.error(t("settings.mature.errorFallback"))
    } finally {
      setPending(false)
    }
  }

  const handleCheckedChange = (checked: boolean) => {
    if (pending) return
    if (checked) {
      setConfirmOpen(true)
      return
    }
    void persistShowMature(false, { ageConfirmed: false })
  }

  return (
    <section className="max-w-2xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("settings.mature.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("settings.mature.description")}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldAlertIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
              />
              <Label htmlFor={switchId} className="text-base font-medium">
                {t("settings.mature.switchLabel")}
              </Label>
            </div>
            <p id={hintId} className="text-sm text-muted-foreground">
              {t("settings.mature.switchHint")}
            </p>
            <p className="text-xs font-medium text-foreground">
              {t(
                showMature
                  ? "settings.mature.enabledStatus"
                  : "settings.mature.disabledStatus"
              )}
            </p>
          </div>

          <Switch
            id={switchId}
            checked={showMature}
            disabled={pending}
            aria-describedby={hintId}
            onCheckedChange={handleCheckedChange}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!pending) {
            setConfirmOpen(nextOpen)
          }
        }}
        title={t("settings.mature.confirmTitle")}
        description={t("settings.mature.confirmDesc")}
        confirmLabel={t("settings.mature.confirmButton")}
        loading={pending}
        onConfirm={() => persistShowMature(true, { ageConfirmed: true })}
      />
    </section>
  )
}
