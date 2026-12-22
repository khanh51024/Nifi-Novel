"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { AlertTriangleIcon, ImagePlayIcon, RefreshCwIcon } from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatDate, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  ADMIN_CONFIG_QUERY_KEYS,
  updateAdminConfig,
} from "@/features/admin/config/admin-config-api"
import { AdminApiError } from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import type { AdminConfig, AdminConfigEntry } from "@/lib/contracts/admin"

type FeatureKey = "feature.maintenance" | "feature.giphy"

function formatUpdatedAt(iso: string): string {
  return formatDate(iso, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

export interface FeaturesTabProps {
  data: AdminConfig | undefined
  isLoading: boolean
  isFetching: boolean
  error: unknown
  onRefresh: () => void
}

export function FeaturesTab({
  data,
  isLoading,
  isFetching,
  error,
  onRefresh,
}: FeaturesTabProps) {
  const queryClient = useQueryClient()
  const [confirmMaintenanceOpen, setConfirmMaintenanceOpen] =
    React.useState(false)
  const [mfaRequired, setMfaRequired] = React.useState(false)
  const [pendingKey, setPendingKey] = React.useState<FeatureKey | null>(null)

  const toggleMutation = useMutation({
    mutationFn: (payload: {
      key: FeatureKey
      value: boolean
      isPublic: boolean
      label: string
    }) =>
      updateAdminConfig({
        key: payload.key,
        value: payload.value,
        isPublic: payload.isPublic,
      }),
    onMutate: (variables) => {
      setPendingKey(variables.key)
    },
    onSuccess: (updated, variables) => {
      setMfaRequired(false)
      setConfirmMaintenanceOpen(false)
      queryClient.setQueryData<AdminConfig>(
        ADMIN_CONFIG_QUERY_KEYS.config,
        (current) => {
          if (!current) return { entries: [updated] }
          const exists = current.entries.some((e) => e.key === updated.key)
          return {
            entries: exists
              ? current.entries.map((item) =>
                  item.key === updated.key ? updated : item
                )
              : [...current.entries, updated],
          }
        }
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.config,
      })
      notify.success(
        t("admin.config.toasts.featureUpdated", { feature: variables.label })
      )
    },
    onError: (err) => {
      setConfirmMaintenanceOpen(false)
      if (err instanceof AdminApiError) {
        if (err.isMfaRequired) {
          setMfaRequired(true)
          return
        }
        notify.error(err.problem.detail ?? err.message, {
          requestId: err.problem.requestId,
        })
      } else {
        notify.error(t("admin.errors.saveConfig"))
      }
    },
    onSettled: () => {
      setPendingKey(null)
    },
  })

  if (mfaRequired || (error instanceof AdminApiError && error.isMfaRequired)) {
    return <AdminMfaState nextPath="/admin/cau-hinh" />
  }

  if (isLoading) {
    return <AdminListSkeleton count={2} />
  }

  if (error) {
    const problem = error instanceof AdminApiError ? error.problem : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={
          error instanceof Error ? error.message : t("admin.errors.loadConfig")
        }
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={onRefresh}
      />
    )
  }

  const entries = data?.entries ?? []
  const findEntry = (key: FeatureKey): AdminConfigEntry | undefined =>
    entries.find((item) => item.key === key)

  const maintenanceEntry = findEntry("feature.maintenance")
  const giphyEntry = findEntry("feature.giphy")

  const maintenanceEnabled = maintenanceEntry?.value === true
  const giphyEnabled = giphyEntry?.value === true

  const submitToggle = (key: FeatureKey, nextValue: boolean) => {
    const entry = findEntry(key)
    const label =
      key === "feature.maintenance"
        ? t("admin.config.features.maintenanceTitle")
        : t("admin.config.features.giphyTitle")

    toggleMutation.mutate({
      key,
      value: nextValue,
      isPublic: entry?.isPublic ?? true,
      label,
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InlineAlert
          variant="info"
          description={t("admin.config.features.phaseNote")}
          className="flex-1"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={isFetching && !isLoading}
          onClick={onRefresh}
          className="min-h-9 shrink-0"
        >
          <RefreshCwIcon aria-hidden="true" className="size-4" />
          <span>{t("admin.config.refresh")}</span>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("admin.config.features.heading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            data-testid="feature-card-maintenance"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div
                aria-hidden="true"
                className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning-bg text-warning-text"
              >
                <AlertTriangleIcon className="size-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Label
                    htmlFor="feature-maintenance-switch"
                    className="cursor-pointer text-sm font-semibold text-foreground"
                  >
                    {t("admin.config.features.maintenanceTitle")}
                  </Label>
                  <Badge
                    variant={maintenanceEnabled ? "destructive" : "secondary"}
                  >
                    {maintenanceEnabled
                      ? t("admin.config.features.statusOn")
                      : t("admin.config.features.statusOff")}
                  </Badge>
                </div>
                <CardDescription>
                  {t("admin.config.features.maintenanceDesc")}
                </CardDescription>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    feature.maintenance
                  </code>
                  {maintenanceEntry ? (
                    <span>
                      {t("admin.config.ai.updatedAt", {
                        time: formatUpdatedAt(maintenanceEntry.updatedAt),
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex min-h-9 items-center">
              <Switch
                id="feature-maintenance-switch"
                checked={maintenanceEnabled}
                disabled={pendingKey === "feature.maintenance"}
                aria-label={t("admin.config.features.maintenanceToggleAria")}
                onCheckedChange={(checked) => {
                  if (checked) {
                    setConfirmMaintenanceOpen(true)
                  } else {
                    submitToggle("feature.maintenance", false)
                  }
                }}
              />
            </div>
          </div>

          <div
            data-testid="feature-card-giphy"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div
                aria-hidden="true"
                className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
              >
                <ImagePlayIcon className="size-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Label
                    htmlFor="feature-giphy-switch"
                    className="cursor-pointer text-sm font-semibold text-foreground"
                  >
                    {t("admin.config.features.giphyTitle")}
                  </Label>
                  <Badge variant={giphyEnabled ? "default" : "secondary"}>
                    {giphyEnabled
                      ? t("admin.config.features.statusOn")
                      : t("admin.config.features.statusOff")}
                  </Badge>
                </div>
                <CardDescription>
                  {t("admin.config.features.giphyDesc")}
                </CardDescription>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    feature.giphy
                  </code>
                  {giphyEntry ? (
                    <span>
                      {t("admin.config.ai.updatedAt", {
                        time: formatUpdatedAt(giphyEntry.updatedAt),
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex min-h-9 items-center">
              <Switch
                id="feature-giphy-switch"
                checked={giphyEnabled}
                disabled={pendingKey === "feature.giphy"}
                aria-label={t("admin.config.features.giphyToggleAria")}
                onCheckedChange={(checked) => {
                  submitToggle("feature.giphy", checked)
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmMaintenanceOpen}
        onOpenChange={setConfirmMaintenanceOpen}
        destructive
        loading={pendingKey === "feature.maintenance"}
        title={t("admin.config.features.maintenanceDialog.title")}
        description={t("admin.config.features.maintenanceDialog.description")}
        confirmLabel={t("admin.config.features.maintenanceDialog.confirm")}
        onConfirm={() => {
          submitToggle("feature.maintenance", true)
        }}
      />
    </div>
  )
}
