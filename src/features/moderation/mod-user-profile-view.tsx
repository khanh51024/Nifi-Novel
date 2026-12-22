"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  BanIcon,
  CalendarIcon,
  CheckCircle2Icon,
  ClockIcon,
  EyeOffIcon,
  FlagIcon,
  GavelIcon,
  HistoryIcon,
  MessageSquareOffIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UnlockIcon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  banModUser,
  fetchModUserProfile,
  ModApiError,
  muteModUser,
  shouldRetryModQuery,
  unbanModUser,
  warnModUser,
} from "@/features/moderation/mod-api"
import {
  formatModDate,
  formatModDateTime,
  getHistoryKindLabel,
  getInitials,
  getRoleLabel,
  isActiveRestriction,
} from "@/features/moderation/mod-format"
import { ModMfaState } from "@/features/moderation/mod-guard"
import { ModUserSkeleton } from "@/features/moderation/mod-skeletons"
import {
  ModUserActionDialog,
  type ModUserActionKind,
  type ModUserActionPayload,
} from "@/features/moderation/mod-user-action-dialog"
import type { ModUserProfile } from "@/lib/contracts/moderation"

const HISTORY_ICONS: Record<
  ModUserProfile["history"][number]["kind"],
  React.ComponentType<{ className?: string }>
> = {
  report: FlagIcon,
  decision: GavelIcon,
  warning: AlertTriangleIcon,
  mute: MessageSquareOffIcon,
  ban: BanIcon,
  unban: UnlockIcon,
  hide: EyeOffIcon,
}

export function ModUserProfileView({
  userId,
  isAdmin,
}: {
  userId: string
  isAdmin: boolean
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const nextPath = `/mod/nguoi-dung/${userId}`

  const [actionDialog, setActionDialog] = React.useState<{
    open: boolean
    kind: ModUserActionKind | null
  }>({ open: false, kind: null })
  const [actionError, setActionError] = React.useState<
    ModApiError | Error | null
  >(null)

  const [unbanOpen, setUnbanOpen] = React.useState(false)
  const [unbanError, setUnbanError] = React.useState<
    ModApiError | Error | null
  >(null)

  const queryKey = React.useMemo(() => ["mod", "user", userId] as const, [userId])

  const profileQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchModUserProfile(userId, signal),
    retry: shouldRetryModQuery,
  })

  React.useEffect(() => {
    if (
      profileQuery.error instanceof ModApiError &&
      profileQuery.error.isUnauthenticated
    ) {
      router.replace(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
    }
  }, [profileQuery.error, router, nextPath])

  const userActionMutation = useMutation({
    mutationFn: async (payload: ModUserActionPayload) => {
      if (payload.kind === "warn") {
        await warnModUser(userId, { message: payload.message })
      } else if (payload.kind === "mute") {
        await muteModUser(userId, {
          until: payload.until,
          reason: payload.reason,
        })
      } else {
        await banModUser(userId, {
          until: payload.until,
          reason: payload.reason,
        })
      }
    },
    onSuccess: (_data, payload) => {
      const name = profileQuery.data?.user.displayName ?? ""
      setActionError(null)
      setActionDialog({ open: false, kind: null })
      if (payload.kind === "warn") {
        notify.success(t("mod.user.toasts.warned", { name }))
      } else if (payload.kind === "mute") {
        notify.success(t("mod.user.toasts.muted", { name }))
      } else {
        notify.success(t("mod.user.toasts.banned", { name }))
      }
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
        return
      }
      if (error instanceof ModApiError && error.isRateLimited) {
        notify.warning(error.message)
      } else if (
        error instanceof ModApiError &&
        error.problem.code === "MAINTENANCE"
      ) {
        notify.fromProblem(error.problem)
      }
      setActionError(
        error instanceof Error ? error : new Error(t("mod.errors.userAction"))
      )
    },
  })

  const unbanMutation = useMutation({
    mutationFn: async () => {
      await unbanModUser(userId)
    },
    onSuccess: () => {
      const name = profileQuery.data?.user.displayName ?? ""
      setUnbanError(null)
      setUnbanOpen(false)
      notify.success(t("mod.user.toasts.unbanned", { name }))
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
        return
      }
      setUnbanOpen(false)
      const err =
        error instanceof Error ? error : new Error(t("mod.errors.userAction"))
      setUnbanError(err)
      notify.error(err.message)
    },
  })

  const queryError = profileQuery.error

  if (queryError instanceof ModApiError && queryError.isMfaRequired) {
    return <ModMfaState nextPath={nextPath} />
  }

  if (profileQuery.isLoading) {
    return <ModUserSkeleton />
  }

  if (queryError) {
    if (queryError instanceof ModApiError && queryError.isNotFound) {
      return (
        <div className="space-y-4">
          <EmptyState
            title={t("mod.user.notFoundTitle")}
            description={t("mod.user.notFoundDesc")}
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/mod">{t("mod.layout.backToQueue")}</Link>
              </Button>
            }
          />
        </div>
      )
    }

    return (
      <ErrorState
        code={
          queryError instanceof ModApiError
            ? queryError.problem.code
            : "INTERNAL"
        }
        message={
          queryError instanceof Error
            ? queryError.message
            : t("mod.errors.loadUser")
        }
        requestId={
          queryError instanceof ModApiError
            ? queryError.problem.requestId
            : undefined
        }
        retryAfter={
          queryError instanceof ModApiError
            ? queryError.problem.retryAfter
            : undefined
        }
        onRetry={
          queryError instanceof ModApiError && queryError.isForbidden
            ? undefined
            : () => void profileQuery.refetch()
        }
      />
    )
  }

  const profile = profileQuery.data
  if (!profile) return null

  const { user, counts, history } = profile
  const targetIsStaff =
    user.roles.includes("moderator") || user.roles.includes("admin")
  const isBanned = isActiveRestriction(user.bannedUntil)
  const isPermanentBan = user.bannedUntil === "infinity"
  const isMuted = isActiveRestriction(user.mutedUntil)

  const canMuteOrBan = isAdmin || !targetIsStaff
  // For moderator: show Unban whenever currently banned, target is not staff, and not permanent.
  // If total duration from ban time exceeds 7 days, the RPC returns 403 and we show its detail.
  const canUnban =
    isBanned && (isAdmin || (!targetIsStaff && !isPermanentBan))

  const unbanIsMfa =
    unbanError instanceof ModApiError && unbanError.isMfaRequired

  return (
    <section aria-labelledby="mod-user-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/mod">
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
              <span>{t("mod.layout.backToQueue")}</span>
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/mod/bao-cao">{t("mod.layout.backToReports")}</Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              <Avatar className="size-14 shrink-0">
                {user.avatarUrl ? (
                  <AvatarImage src={user.avatarUrl} alt={user.displayName} />
                ) : null}
                <AvatarFallback className="text-base font-semibold">
                  {getInitials(user.displayName)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 space-y-1">
                <h1
                  id="mod-user-heading"
                  className="truncate text-xl font-bold tracking-tight text-foreground"
                >
                  {user.displayName}
                </h1>
                <p className="text-sm text-muted-foreground">
                  @{user.username}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CalendarIcon aria-hidden="true" className="size-3.5" />
                    <span>
                      {t("mod.user.createdAt", {
                        date: formatModDate(user.createdAt),
                      })}
                    </span>
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
                    <span>
                      {t("mod.user.trustLevelLabel", {
                        level: formatNumber(user.trustLevel),
                      })}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5" aria-label={t("mod.user.rolesLabel")}>
              {user.roles.map((role) => (
                <Badge
                  key={role}
                  variant={
                    role === "admin" || role === "moderator"
                      ? "default"
                      : "secondary"
                  }
                  className="h-6 px-2.5 text-xs"
                >
                  {getRoleLabel(role)}
                </Badge>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {isBanned ? (
              <Badge
                variant="outline"
                className="h-auto min-h-7 gap-1.5 border-destructive-border bg-destructive-bg px-3 py-1 text-xs font-medium text-destructive-text"
              >
                <BanIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>
                  {isPermanentBan
                    ? t("mod.user.statusBannedPermanent")
                    : t("mod.user.statusBannedUntil", {
                        until: formatModDateTime(user.bannedUntil!),
                      })}
                </span>
              </Badge>
            ) : null}

            {isMuted && user.mutedUntil ? (
              <Badge
                variant="outline"
                className="h-auto min-h-7 gap-1.5 border-warning-border bg-warning-bg px-3 py-1 text-xs font-medium text-warning-text"
              >
                <MessageSquareOffIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <span>
                  {t("mod.user.statusMutedUntil", {
                    until: formatModDateTime(user.mutedUntil),
                  })}
                </span>
              </Badge>
            ) : null}

            {!isBanned && !isMuted ? (
              <Badge
                variant="outline"
                className="h-7 gap-1.5 border-success-border bg-success-bg px-3 text-xs font-medium text-success-text"
              >
                <CheckCircle2Icon aria-hidden="true" className="size-3.5" />
                <span>{t("mod.user.statusNormal")}</span>
              </Badge>
            ) : null}
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/25 p-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mod.user.stats.reportsAgainst")}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(counts.reportsAgainst)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 p-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mod.user.stats.rejectedContent")}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(counts.rejectedContent)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 p-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mod.user.stats.warnings")}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {formatNumber(counts.warnings)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="text-base">{t("mod.user.actionsTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {t("mod.user.actionsDescription")}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setActionError(null)
                setUnbanError(null)
                setActionDialog({ open: true, kind: "warn" })
              }}
            >
              <AlertTriangleIcon aria-hidden="true" className="size-4" />
              <span>{t("mod.user.warnButton")}</span>
            </Button>

            {canMuteOrBan ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setActionError(null)
                  setUnbanError(null)
                  setActionDialog({ open: true, kind: "mute" })
                }}
              >
                <MessageSquareOffIcon aria-hidden="true" className="size-4" />
                <span>{t("mod.user.muteButton")}</span>
              </Button>
            ) : null}

            {canMuteOrBan ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setActionError(null)
                  setUnbanError(null)
                  setActionDialog({ open: true, kind: "ban" })
                }}
              >
                <BanIcon aria-hidden="true" className="size-4" />
                <span>{t("mod.user.banButton")}</span>
              </Button>
            ) : null}

            {canUnban ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setUnbanError(null)
                  setUnbanOpen(true)
                }}
              >
                <UnlockIcon aria-hidden="true" className="size-4" />
                <span>{t("mod.user.unbanButton")}</span>
              </Button>
            ) : null}
          </div>

          {!isAdmin && targetIsStaff ? (
            <InlineAlert
              variant="info"
              description={t("mod.user.staffRestrictionNote")}
            />
          ) : null}

          {!isAdmin && !targetIsStaff && isBanned && isPermanentBan ? (
            <InlineAlert
              variant="info"
              description={t("mod.user.permanentBanRestrictionNote")}
            />
          ) : null}

          {unbanError ? (
            <InlineAlert
              variant={unbanIsMfa ? "warning" : "error"}
              description={unbanError.message}
              action={
                unbanIsMfa ? (
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/xac-minh-mfa?next=${encodeURIComponent(nextPath)}`}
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <HistoryIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            <span>{t("mod.user.historyTitle")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <EmptyState
              icon={<HistoryIcon className="size-5" />}
              title={t("mod.user.historyEmptyTitle")}
              description={t("mod.user.historyEmptyDesc")}
            />
          ) : (
            <ol className="space-y-3">
              {history.map((entry, index) => {
                const Icon = HISTORY_ICONS[entry.kind]
                const isSevere =
                  entry.kind === "ban" ||
                  entry.kind === "mute" ||
                  entry.kind === "hide"

                return (
                  <li
                    key={`${entry.at}-${entry.kind}-${index}`}
                    className="flex gap-3 rounded-lg border border-border/80 bg-muted/20 p-3.5"
                  >
                    <div
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border",
                        isSevere
                          ? "border-destructive-border bg-destructive-bg text-destructive-text"
                          : "border-border bg-background text-muted-foreground"
                      )}
                    >
                      <Icon className="size-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="outline" className="h-6 px-2 text-xs">
                          {getHistoryKindLabel(entry.kind)}
                        </Badge>
                        <time
                          dateTime={entry.at}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                        >
                          <ClockIcon aria-hidden="true" className="size-3" />
                          <span>{formatModDateTime(entry.at)}</span>
                        </time>
                      </div>

                      <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                        {entry.summary}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        {entry.actor ? (
                          <Link
                            href={`/mod/nguoi-dung/${entry.actor.id}`}
                            className="font-medium text-primary underline-offset-4 hover:underline"
                          >
                            {t("mod.user.historyActor", {
                              name: entry.actor.displayName,
                            })}
                          </Link>
                        ) : (
                          t("mod.user.historyActorSystem")
                        )}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      <ModUserActionDialog
        open={actionDialog.open}
        kind={actionDialog.kind}
        userId={userId}
        displayName={user.displayName}
        isAdmin={isAdmin}
        nextPath={nextPath}
        isSubmitting={userActionMutation.isPending}
        error={actionError}
        onOpenChange={(open) => {
          setActionDialog((prev) => ({ ...prev, open }))
          if (!open) setActionError(null)
        }}
        onSubmit={(payload) => {
          userActionMutation.mutate(payload)
        }}
      />

      <ConfirmDialog
        open={unbanOpen}
        onOpenChange={setUnbanOpen}
        title={t("mod.user.unbanDialog.title", { name: user.displayName })}
        description={t("mod.user.unbanDialog.description", {
          name: user.displayName,
        })}
        confirmLabel={t("mod.user.unbanDialog.confirm")}
        loading={unbanMutation.isPending}
        onConfirm={() => {
          unbanMutation.mutate()
        }}
      />
    </section>
  )
}
