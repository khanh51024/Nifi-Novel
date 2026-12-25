"use client"

import "@/components/i18n/register-admin"
import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { refreshAfterWrite } from "@/features/admin/shared/refresh-after-write"
import {
  BanIcon,
  CheckIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  UnlockIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { SearchInput } from "@/components/common/search-input"
import { formatNumber, t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  AdminApiError,
  fetchAdminUsers,
  setAdminUserRole,
  setAdminUserTrust,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import {
  banModUser,
  ModApiError,
  unbanModUser,
} from "@/features/moderation/mod-api"
import {
  formatModDate,
  formatModDateTime,
  getInitials,
  getRoleLabel,
  isActiveRestriction,
} from "@/features/moderation/mod-format"
import {
  ModUserActionDialog,
  type ModUserActionPayload,
} from "@/features/moderation/mod-user-action-dialog"
import type { AdminUser, AdminUserPage } from "@/lib/contracts/admin"
import type { AppRole } from "@/lib/schemas/admin"

const PAGE_LIMIT = 20
const MANAGEABLE_ROLES: readonly Exclude<AppRole, "reader">[] = [
  "author",
  "moderator",
  "admin",
]
const FILTER_ROLES: readonly AppRole[] = [
  "reader",
  "author",
  "moderator",
  "admin",
]
const TRUST_LEVELS = [0, 1, 2, 3] as const
const USERS_NEXT_PATH = "/admin/nguoi-dung"

type RoleFilterValue = AppRole | "all"

interface PendingRoleChange {
  user: AdminUser
  role: Exclude<AppRole, "reader">
  grant: boolean
}

const USERS_QUERY_KEY = ["admin", "users"] as const

export function AdminUserList({ currentUserId }: { currentUserId: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [searchInput, setSearchInput] = React.useState("")
  const [submittedQuery, setSubmittedQuery] = React.useState("")
  const [roleFilter, setRoleFilter] = React.useState<RoleFilterValue>("all")

  const [actionAlert, setActionAlert] = React.useState<
    AdminApiError | ModApiError | Error | null
  >(null)

  const [pendingRoleChange, setPendingRoleChange] =
    React.useState<PendingRoleChange | null>(null)
  const [pendingTrustUserId, setPendingTrustUserId] = React.useState<
    string | null
  >(null)

  const [banTarget, setBanTarget] = React.useState<AdminUser | null>(null)
  const [banError, setBanError] = React.useState<ModApiError | Error | null>(
    null
  )
  const [unbanTarget, setUnbanTarget] = React.useState<AdminUser | null>(null)

  const roleParam = roleFilter === "all" ? undefined : roleFilter
  const hasFilters = submittedQuery.length > 0 || roleFilter !== "all"

  const usersQuery = useInfiniteQuery({
    queryKey: [...USERS_QUERY_KEY, submittedQuery, roleFilter] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchAdminUsers({
        q: submittedQuery || undefined,
        role: roleParam,
        cursor: pageParam,
        limit: PAGE_LIMIT,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: shouldRetryAdminQuery,
  })

  React.useEffect(() => {
    if (
      usersQuery.error instanceof AdminApiError &&
      usersQuery.error.isUnauthenticated
    ) {
      router.replace(`/dang-nhap?next=${encodeURIComponent(USERS_NEXT_PATH)}`)
    }
  }, [usersQuery.error, router])

  const patchUserInCache = React.useCallback(
    (updated: AdminUser) => {
      queryClient.setQueriesData<InfiniteData<AdminUserPage>>(
        { queryKey: USERS_QUERY_KEY },
        (previous) => {
          if (!previous) return previous
          return {
            ...previous,
            pages: previous.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.id === updated.id ? updated : item
              ),
            })),
          }
        }
      )
    },
    [queryClient]
  )

  const roleMutation = useMutation({
    mutationFn: ({ user, role, grant }: PendingRoleChange) =>
      setAdminUserRole(user.id, { role, grant }),
    onSuccess: (updated, variables) => {
      void refreshAfterWrite(queryClient, USERS_QUERY_KEY, () =>
        patchUserInCache(updated)
      )
      setActionAlert(null)
      setPendingRoleChange(null)
      notify.success(
        variables.grant
          ? t("admin.users.toasts.roleGranted", {
              role: getRoleLabel(variables.role),
              name: variables.user.displayName,
            })
          : t("admin.users.toasts.roleRevoked", {
              role: getRoleLabel(variables.role),
              name: variables.user.displayName,
            })
      )
    },
    onError: (error) => {
      setPendingRoleChange(null)
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(USERS_NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error ? error : new Error(t("admin.errors.updateRole"))
      setActionAlert(err)
      notify.error(err.message)
      // Mất kết nối sau khi máy chủ đã ghi: tải lại để vai trò hiển thị đúng thực tế.
      void refreshAfterWrite(queryClient, USERS_QUERY_KEY)
    },
  })

  const trustMutation = useMutation({
    mutationFn: ({ user, trustLevel }: { user: AdminUser; trustLevel: number }) =>
      setAdminUserTrust(user.id, { trustLevel }),
    onMutate: ({ user }) => {
      setPendingTrustUserId(user.id)
      setActionAlert(null)
    },
    onSuccess: (updated, variables) => {
      void refreshAfterWrite(queryClient, USERS_QUERY_KEY, () =>
        patchUserInCache(updated)
      )
      notify.success(
        t("admin.users.toasts.trustUpdated", {
          name: variables.user.displayName,
          level: updated.trustLevel,
        })
      )
    },
    onError: (error) => {
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(USERS_NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.updateTrust"))
      setActionAlert(err)
      notify.error(err.message)
    },
    onSettled: () => {
      setPendingTrustUserId(null)
    },
  })

  const banMutation = useMutation({
    mutationFn: async ({
      user,
      payload,
    }: {
      user: AdminUser
      payload: ModUserActionPayload
    }) => {
      if (payload.kind !== "ban") return
      await banModUser(user.id, {
        until: payload.until,
        reason: payload.reason,
      })
    },
    onSuccess: (_data, variables) => {
      setBanError(null)
      setBanTarget(null)
      setActionAlert(null)
      notify.success(
        t("admin.users.toasts.banned", { name: variables.user.displayName })
      )
      void refreshAfterWrite(queryClient, USERS_QUERY_KEY)
    },
    onError: (error) => {
      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(USERS_NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error ? error : new Error(t("mod.errors.userAction"))
      setBanError(err)
      if (error instanceof ModApiError && error.isRateLimited) {
        notify.warning(err.message)
      } else if (
        error instanceof ModApiError &&
        error.problem.code === "MAINTENANCE"
      ) {
        notify.fromProblem(error.problem)
      }
    },
  })

  const unbanMutation = useMutation({
    mutationFn: (user: AdminUser) => unbanModUser(user.id),
    onSuccess: (_data, user) => {
      setUnbanTarget(null)
      setActionAlert(null)
      notify.success(
        t("admin.users.toasts.unbanned", { name: user.displayName })
      )
      void refreshAfterWrite(queryClient, USERS_QUERY_KEY)
    },
    onError: (error) => {
      setUnbanTarget(null)
      if (error instanceof ModApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(USERS_NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error ? error : new Error(t("mod.errors.userAction"))
      setActionAlert(err)
      notify.error(err.message)
    },
  })

  const users = React.useMemo(
    () => usersQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [usersQuery.data]
  )

  const isActionAlertMfa =
    (actionAlert instanceof AdminApiError ||
      actionAlert instanceof ModApiError) &&
    actionAlert.isMfaRequired

  const handleClearFilters = () => {
    setSearchInput("")
    setSubmittedQuery("")
    setRoleFilter("all")
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="min-w-0 flex-1 sm:min-w-64">
          <SearchInput
            id="admin-users-search"
            value={searchInput}
            onValueChange={setSearchInput}
            onSearch={(query) => setSubmittedQuery(query)}
            debounceMs={300}
            minChars={2}
            label={t("admin.users.searchLabel")}
            placeholder={t("admin.users.searchPlaceholder")}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={roleFilter}
            onValueChange={(value) => setRoleFilter(value as RoleFilterValue)}
          >
            <SelectTrigger
              aria-label={t("admin.users.roleFilterLabel")}
              className="min-h-9 min-w-40 bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.users.roleAll")}</SelectItem>
              {FILTER_ROLES.map((role) => (
                <SelectItem key={role} value={role}>
                  {getRoleLabel(role)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9"
              onClick={handleClearFilters}
            >
              {t("admin.users.clearFilters")}
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            disabled={usersQuery.isFetching}
            onClick={() => void usersQuery.refetch()}
          >
            <RefreshCwIcon
              aria-hidden="true"
              className={cn(
                "size-3.5",
                usersQuery.isFetching && "animate-spin"
              )}
            />
            <span>{t("admin.users.refresh")}</span>
          </Button>
        </div>
      </div>

      {actionAlert ? (
        <InlineAlert
          variant={isActionAlertMfa ? "warning" : "error"}
          description={actionAlert.message}
          dismissible
          onDismiss={() => setActionAlert(null)}
          action={
            isActionAlertMfa ? (
              <Button asChild size="sm" variant="outline">
                <Link
                  href={`/xac-minh-mfa?next=${encodeURIComponent(USERS_NEXT_PATH)}`}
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

      {usersQuery.isLoading ? (
        <AdminListSkeleton />
      ) : usersQuery.isError ? (
        usersQuery.error instanceof AdminApiError &&
        usersQuery.error.isMfaRequired ? (
          <AdminMfaState nextPath={USERS_NEXT_PATH} />
        ) : (
          <ErrorState
            code={
              usersQuery.error instanceof AdminApiError
                ? usersQuery.error.problem.code
                : "INTERNAL"
            }
            message={
              usersQuery.error instanceof Error
                ? usersQuery.error.message
                : t("admin.errors.loadUsers")
            }
            requestId={
              usersQuery.error instanceof AdminApiError
                ? usersQuery.error.problem.requestId
                : undefined
            }
            retryAfter={
              usersQuery.error instanceof AdminApiError
                ? usersQuery.error.problem.retryAfter
                : undefined
            }
            onRetry={() => void usersQuery.refetch()}
          />
        )
      ) : users.length === 0 ? (
        <EmptyState
          icon={<UsersIcon className="size-5" />}
          title={
            hasFilters
              ? t("admin.users.emptyFilteredTitle")
              : t("admin.users.emptyTitle")
          }
          description={
            hasFilters
              ? t("admin.users.emptyFilteredDesc")
              : t("admin.users.emptyDesc")
          }
          action={
            hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearFilters}
              >
                {t("admin.users.clearFilters")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          <p
            aria-live="polite"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("admin.users.resultCount", {
              count: formatNumber(users.length),
            })}
          </p>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div
              aria-hidden="true"
              className="hidden border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:grid lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.7fr)_7.5rem_minmax(0,1.2fr)_5rem_minmax(0,1.3fr)] lg:items-center lg:gap-3"
            >
              <span>{t("admin.users.columns.user")}</span>
              <span>{t("admin.users.columns.roles")}</span>
              <span>{t("admin.users.columns.trust")}</span>
              <span>{t("admin.users.columns.status")}</span>
              <span>{t("admin.users.columns.novels")}</span>
              <span className="text-right">{t("admin.users.columns.actions")}</span>
            </div>

            <div className="divide-y divide-border">
              {users.map((user) => {
                const isSelf = user.id === currentUserId
                const isBanned = isActiveRestriction(user.bannedUntil)
                const isMuted = isActiveRestriction(user.mutedUntil)
                const isUpdatingTrust = pendingTrustUserId === user.id

                return (
                  <article
                    key={user.id}
                    data-testid={`admin-user-row-${user.id}`}
                    className="grid gap-3 p-4 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.7fr)_7.5rem_minmax(0,1.2fr)_5rem_minmax(0,1.3fr)] lg:items-center"
                  >
                    {/* User info */}
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar className="size-10 shrink-0 border border-border">
                        {user.avatarUrl ? (
                          <AvatarImage
                            src={user.avatarUrl}
                            alt={user.displayName}
                          />
                        ) : null}
                        <AvatarFallback className="text-xs font-semibold">
                          {getInitials(user.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {user.displayName}
                          </p>
                          {isSelf ? (
                            <Badge variant="secondary" className="h-5 text-[11px]">
                              {t("admin.users.youBadge")}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          @{user.username}
                        </p>
                        <p className="break-all text-xs text-muted-foreground">
                          {user.email}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {t("admin.users.joinedAt", {
                            date: formatModDate(user.createdAt),
                          })}
                        </p>
                      </div>
                    </div>

                    {/* Roles */}
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground lg:hidden">
                        {t("admin.users.columns.roles")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {MANAGEABLE_ROLES.map((role) => {
                          const hasRole = user.roles.includes(role)
                          const isSelfAdminLock =
                            isSelf && role === "admin" && hasRole
                          const roleLabel = getRoleLabel(role)

                          return (
                            <Button
                              key={role}
                              type="button"
                              size="sm"
                              variant={hasRole ? "secondary" : "outline"}
                              disabled={
                                isSelfAdminLock || roleMutation.isPending
                              }
                              title={
                                isSelfAdminLock
                                  ? t("admin.users.selfAdminHint")
                                  : undefined
                              }
                              aria-label={
                                hasRole
                                  ? t("admin.users.roleRevokeAria", {
                                      role: roleLabel,
                                      name: user.displayName,
                                    })
                                  : t("admin.users.roleGrantAria", {
                                      role: roleLabel,
                                      name: user.displayName,
                                    })
                              }
                              aria-pressed={hasRole}
                              className={cn(
                                "min-h-9 gap-1 px-2.5 text-xs",
                                hasRole &&
                                  "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                              )}
                              onClick={() => {
                                if (isSelfAdminLock) return
                                setPendingRoleChange({
                                  user,
                                  role,
                                  grant: !hasRole,
                                })
                              }}
                            >
                              {hasRole ? (
                                <CheckIcon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              ) : (
                                <PlusIcon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              )}
                              <span>{roleLabel}</span>
                              {hasRole && !isSelfAdminLock ? (
                                <XIcon
                                  aria-hidden="true"
                                  className="size-3 opacity-70"
                                />
                              ) : null}
                            </Button>
                          )
                        })}
                      </div>
                      {isSelf && user.roles.includes("admin") ? (
                        <p className="text-[11px] text-muted-foreground">
                          {t("admin.users.selfAdminHint")}
                        </p>
                      ) : null}
                    </div>

                    {/* Trust level */}
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground lg:hidden">
                        {t("admin.users.columns.trust")}
                      </p>
                      <Select
                        value={String(user.trustLevel)}
                        disabled={isUpdatingTrust}
                        onValueChange={(value) => {
                          const nextLevel = Number(value)
                          if (
                            Number.isInteger(nextLevel) &&
                            nextLevel !== user.trustLevel
                          ) {
                            trustMutation.mutate({
                              user,
                              trustLevel: nextLevel,
                            })
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label={t("admin.users.trustLabel", {
                            name: user.displayName,
                          })}
                          className="min-h-9 w-full bg-background sm:w-28"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TRUST_LEVELS.map((level) => (
                            <SelectItem key={level} value={String(level)}>
                              {t("admin.users.trustLevelOption", { level })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Status */}
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground lg:hidden">
                        {t("admin.users.columns.status")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {isBanned ? (
                          <Badge variant="destructive" className="text-xs">
                            {user.bannedUntil === "infinity"
                              ? t("admin.users.statusBannedPermanent")
                              : t("admin.users.statusBannedUntil", {
                                  until: formatModDateTime(user.bannedUntil!),
                                })}
                          </Badge>
                        ) : null}
                        {isMuted ? (
                          <Badge
                            variant="outline"
                            className="border-warning-border bg-warning-bg text-xs text-warning-text"
                          >
                            {t("admin.users.statusMutedUntil", {
                              until: formatModDateTime(user.mutedUntil!),
                            })}
                          </Badge>
                        ) : null}
                        {!isBanned && !isMuted ? (
                          <Badge variant="outline" className="text-xs">
                            {t("admin.users.statusActive")}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    {/* Novel count */}
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground lg:block lg:text-sm">
                      <span className="font-medium lg:hidden">
                        {t("admin.users.columns.novels")}
                      </span>
                      <span className="tabular-nums font-medium text-foreground">
                        {formatNumber(user.novelCount)}
                      </span>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      {isBanned ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={unbanMutation.isPending}
                          aria-label={t("admin.users.unbanButtonAria", {
                            name: user.displayName,
                          })}
                          className="min-h-9"
                          onClick={() => setUnbanTarget(user)}
                        >
                          <UnlockIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{t("admin.users.unbanButton")}</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={isSelf}
                          aria-label={t("admin.users.banButtonAria", {
                            name: user.displayName,
                          })}
                          className="min-h-9"
                          onClick={() => {
                            setBanError(null)
                            setBanTarget(user)
                          }}
                        >
                          <BanIcon aria-hidden="true" className="size-3.5" />
                          <span>{t("admin.users.banButton")}</span>
                        </Button>
                      )}

                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="min-h-9"
                      >
                        <Link
                          href={`/mod/nguoi-dung/${user.id}`}
                          aria-label={t("admin.users.modProfileAria", {
                            name: user.displayName,
                          })}
                        >
                          <span>{t("admin.users.modProfileLink")}</span>
                          <ExternalLinkIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </Link>
                      </Button>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          {usersQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                loading={usersQuery.isFetchingNextPage}
                onClick={() => void usersQuery.fetchNextPage()}
              >
                {usersQuery.isFetchingNextPage
                  ? t("admin.users.loadingMore")
                  : t("admin.users.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {/* Role grant / revoke ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(pendingRoleChange)}
        onOpenChange={(open) => {
          if (!open && !roleMutation.isPending) {
            setPendingRoleChange(null)
          }
        }}
        title={
          pendingRoleChange
            ? pendingRoleChange.grant
              ? t("admin.users.roleDialog.grantTitle", {
                  role: getRoleLabel(pendingRoleChange.role),
                  name: pendingRoleChange.user.displayName,
                })
              : t("admin.users.roleDialog.revokeTitle", {
                  role: getRoleLabel(pendingRoleChange.role),
                  name: pendingRoleChange.user.displayName,
                })
            : ""
        }
        description={
          pendingRoleChange
            ? pendingRoleChange.grant
              ? t("admin.users.roleDialog.grantDesc", {
                  role: getRoleLabel(pendingRoleChange.role),
                  name: pendingRoleChange.user.displayName,
                  email: pendingRoleChange.user.email,
                })
              : t("admin.users.roleDialog.revokeDesc", {
                  role: getRoleLabel(pendingRoleChange.role),
                  name: pendingRoleChange.user.displayName,
                  email: pendingRoleChange.user.email,
                })
            : ""
        }
        confirmLabel={
          pendingRoleChange?.grant
            ? t("admin.users.roleDialog.grantConfirm")
            : t("admin.users.roleDialog.revokeConfirm")
        }
        destructive={pendingRoleChange ? !pendingRoleChange.grant : false}
        loading={roleMutation.isPending}
        onConfirm={() => {
          if (!pendingRoleChange) return
          roleMutation.mutate(pendingRoleChange)
        }}
      />

      {/* Ban dialog reused directly from moderation */}
      <ModUserActionDialog
        open={Boolean(banTarget)}
        kind={banTarget ? "ban" : null}
        userId={banTarget?.id ?? ""}
        displayName={banTarget?.displayName ?? ""}
        isAdmin={true}
        nextPath={USERS_NEXT_PATH}
        isSubmitting={banMutation.isPending}
        error={banError}
        onOpenChange={(open) => {
          if (!open && !banMutation.isPending) {
            setBanTarget(null)
            setBanError(null)
          }
        }}
        onSubmit={(payload) => {
          if (!banTarget) return
          banMutation.mutate({ user: banTarget, payload })
        }}
      />

      {/* Unban ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(unbanTarget)}
        onOpenChange={(open) => {
          if (!open && !unbanMutation.isPending) {
            setUnbanTarget(null)
          }
        }}
        title={
          unbanTarget
            ? t("admin.users.unbanDialog.title", {
                name: unbanTarget.displayName,
              })
            : ""
        }
        description={
          unbanTarget
            ? t("admin.users.unbanDialog.description", {
                name: unbanTarget.displayName,
              })
            : ""
        }
        confirmLabel={t("admin.users.unbanDialog.confirm")}
        loading={unbanMutation.isPending}
        onConfirm={() => {
          if (!unbanTarget) return
          unbanMutation.mutate(unbanTarget)
        }}
      />
    </div>
  )
}
