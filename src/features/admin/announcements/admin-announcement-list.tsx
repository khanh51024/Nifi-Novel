"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CalendarClockIcon,
  MegaphoneIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  StopCircleIcon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AdminAnnouncementDialog } from "@/features/admin/announcements/admin-announcement-dialog"
import {
  AdminApiError,
  createAdminAnnouncement,
  fetchAdminAnnouncements,
  shouldRetryAdminQuery,
  updateAdminAnnouncement,
} from "@/features/admin/shared/admin-api"
import {
  getAnnouncementStatus,
  type AnnouncementLifecycleStatus,
} from "@/features/admin/shared/admin-datetime"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { formatModDateTime } from "@/features/moderation/mod-format"
import type { Announcement } from "@/lib/contracts/notifications"
import type { AnnouncementInput } from "@/lib/schemas/admin"

const NEXT_PATH = "/admin/thong-bao"

function getLifecycleLabel(status: AnnouncementLifecycleStatus): string {
  if (status === "active") return t("admin.announcements.statusActive")
  if (status === "upcoming") return t("admin.announcements.statusUpcoming")
  return t("admin.announcements.statusExpired")
}

export function AdminAnnouncementList() {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [dialogState, setDialogState] = React.useState<{
    open: boolean
    mode: "create" | "edit"
    announcement: Announcement | null
  }>({ open: false, mode: "create", announcement: null })
  const [dialogError, setDialogError] = React.useState<
    AdminApiError | Error | null
  >(null)

  const [endEarlyTarget, setEndEarlyTarget] =
    React.useState<Announcement | null>(null)
  const [actionAlert, setActionAlert] = React.useState<
    AdminApiError | Error | null
  >(null)

  const queryKey = React.useMemo(() => ["admin", "announcements"] as const, [])

  const announcementsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchAdminAnnouncements(signal),
    retry: shouldRetryAdminQuery,
  })

  React.useEffect(() => {
    if (
      announcementsQuery.error instanceof AdminApiError &&
      announcementsQuery.error.isUnauthenticated
    ) {
      router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
    }
  }, [announcementsQuery.error, router])

  const saveMutation = useMutation({
    mutationFn: async (input: AnnouncementInput) => {
      if (dialogState.mode === "edit" && dialogState.announcement) {
        return updateAdminAnnouncement(dialogState.announcement.id, input)
      }
      return createAdminAnnouncement(input)
    },
    onSuccess: (saved) => {
      setDialogError(null)
      setActionAlert(null)
      const wasEdit = dialogState.mode === "edit"
      setDialogState({ open: false, mode: "create", announcement: null })
      notify.success(
        wasEdit
          ? t("admin.announcements.toasts.updated", { title: saved.title })
          : t("admin.announcements.toasts.created", { title: saved.title })
      )
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.saveAnnouncement"))
      setDialogError(err)
      if (error instanceof AdminApiError && error.isRateLimited) {
        notify.warning(err.message)
      }
    },
  })

  const endEarlyMutation = useMutation({
    mutationFn: (announcement: Announcement) => {
      const startsMs = Date.parse(announcement.startsAt)
      const endMs = Math.max(
        Date.now(),
        Number.isFinite(startsMs) ? startsMs + 1000 : Date.now()
      )
      return updateAdminAnnouncement(announcement.id, {
        endsAt: new Date(endMs).toISOString(),
      })
    },
    onSuccess: (updated) => {
      setEndEarlyTarget(null)
      setActionAlert(null)
      notify.success(
        t("admin.announcements.toasts.endedEarly", { title: updated.title })
      )
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      setEndEarlyTarget(null)
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.saveAnnouncement"))
      setActionAlert(err)
      notify.error(err.message)
    },
  })

  const announcements = announcementsQuery.data ?? []
  const isActionMfa =
    actionAlert instanceof AdminApiError && actionAlert.isMfaRequired

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-lg">
            <MegaphoneIcon
              aria-hidden="true"
              className="size-4 text-primary"
            />
            <span>{t("admin.announcements.sectionTitle")}</span>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("admin.announcements.sectionDescription")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            disabled={announcementsQuery.isFetching}
            onClick={() => void announcementsQuery.refetch()}
          >
            <RefreshCwIcon
              aria-hidden="true"
              className={cn(
                "size-3.5",
                announcementsQuery.isFetching && "animate-spin"
              )}
            />
            <span>{t("admin.announcements.refresh")}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-9"
            onClick={() => {
              setDialogError(null)
              setDialogState({
                open: true,
                mode: "create",
                announcement: null,
              })
            }}
          >
            <PlusIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.announcements.createButton")}</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {actionAlert ? (
          <InlineAlert
            variant={isActionMfa ? "warning" : "error"}
            description={actionAlert.message}
            dismissible
            onDismiss={() => setActionAlert(null)}
            action={
              isActionMfa ? (
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/xac-minh-mfa?next=${encodeURIComponent(NEXT_PATH)}`}
                    prefetch={false}
                  >
                    <ShieldAlertIcon
                      aria-hidden="true"
                      className="size-3.5"
                    />
                    <span>{t("admin.layout.mfaCta")}</span>
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : null}

        {announcementsQuery.isLoading ? (
          <AdminListSkeleton count={2} />
        ) : announcementsQuery.isError ? (
          announcementsQuery.error instanceof AdminApiError &&
          announcementsQuery.error.isMfaRequired ? (
            <AdminMfaState nextPath={NEXT_PATH} />
          ) : (
            <ErrorState
              code={
                announcementsQuery.error instanceof AdminApiError
                  ? announcementsQuery.error.problem.code
                  : "INTERNAL"
              }
              message={
                announcementsQuery.error instanceof Error
                  ? announcementsQuery.error.message
                  : t("admin.errors.loadAnnouncements")
              }
              requestId={
                announcementsQuery.error instanceof AdminApiError
                  ? announcementsQuery.error.problem.requestId
                  : undefined
              }
              retryAfter={
                announcementsQuery.error instanceof AdminApiError
                  ? announcementsQuery.error.problem.retryAfter
                  : undefined
              }
              onRetry={() => void announcementsQuery.refetch()}
            />
          )
        ) : announcements.length === 0 ? (
          <EmptyState
            icon={<MegaphoneIcon className="size-5" />}
            title={t("admin.announcements.emptyTitle")}
            description={t("admin.announcements.emptyDesc")}
          />
        ) : (
          <div className="space-y-3">
            <p
              aria-live="polite"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("admin.announcements.resultCount", {
                count: formatNumber(announcements.length),
              })}
            </p>

            <div className="space-y-3">
              {announcements.map((item) => {
                const status = getAnnouncementStatus(item)
                return (
                  <article
                    key={item.id}
                    data-testid={`admin-announcement-${item.id}`}
                    className="space-y-2.5 rounded-xl border border-border bg-background/60 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            item.level === "warning" ? "outline" : "secondary"
                          }
                          className={cn(
                            "text-xs",
                            item.level === "warning" &&
                              "border-warning-border bg-warning-bg text-warning-text"
                          )}
                        >
                          {item.level === "warning"
                            ? t("admin.announcements.levelWarning")
                            : t("admin.announcements.levelInfo")}
                        </Badge>
                        <Badge
                          variant={
                            status === "active"
                              ? "default"
                              : status === "upcoming"
                                ? "outline"
                                : "secondary"
                          }
                          className="text-xs"
                        >
                          {getLifecycleLabel(status)}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-9"
                          aria-label={t("admin.announcements.editButtonAria", {
                            title: item.title,
                          })}
                          onClick={() => {
                            setDialogError(null)
                            setDialogState({
                              open: true,
                              mode: "edit",
                              announcement: item,
                            })
                          }}
                        >
                          <PencilIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{t("admin.announcements.editButton")}</span>
                        </Button>

                        {status === "active" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="min-h-9"
                            disabled={endEarlyMutation.isPending}
                            aria-label={t(
                              "admin.announcements.endEarlyButtonAria",
                              { title: item.title }
                            )}
                            onClick={() => setEndEarlyTarget(item)}
                          >
                            <StopCircleIcon
                              aria-hidden="true"
                              className="size-3.5"
                            />
                            <span>
                              {t("admin.announcements.endEarlyButton")}
                            </span>
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <h3 className="break-words text-sm font-semibold text-foreground">
                        {item.title}
                      </h3>
                      {item.body ? (
                        <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                          {item.body}
                        </p>
                      ) : null}
                    </div>

                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarClockIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      <span>
                        {item.endsAt
                          ? t("admin.announcements.timeRange", {
                              start: formatModDateTime(item.startsAt),
                              end: formatModDateTime(item.endsAt),
                            })
                          : t("admin.announcements.timeFromOpen", {
                              start: formatModDateTime(item.startsAt),
                            })}
                      </span>
                    </p>
                  </article>
                )
              })}
            </div>
          </div>
        )}
      </CardContent>

      <AdminAnnouncementDialog
        open={dialogState.open}
        mode={dialogState.mode}
        initialAnnouncement={dialogState.announcement}
        isSubmitting={saveMutation.isPending}
        serverError={dialogError}
        onOpenChange={(open) => {
          if (!open) {
            setDialogState({
              open: false,
              mode: "create",
              announcement: null,
            })
            setDialogError(null)
          }
        }}
        onSubmit={(input) => saveMutation.mutate(input)}
      />

      <ConfirmDialog
        open={Boolean(endEarlyTarget)}
        onOpenChange={(open) => {
          if (!open && !endEarlyMutation.isPending) {
            setEndEarlyTarget(null)
          }
        }}
        title={
          endEarlyTarget
            ? t("admin.announcements.endEarlyDialog.title", {
                title: endEarlyTarget.title,
              })
            : ""
        }
        description={t("admin.announcements.endEarlyDialog.description")}
        confirmLabel={t("admin.announcements.endEarlyDialog.confirm")}
        destructive
        loading={endEarlyMutation.isPending}
        onConfirm={() => {
          if (!endEarlyTarget) return
          endEarlyMutation.mutate(endEarlyTarget)
        }}
      />
    </Card>
  )
}
