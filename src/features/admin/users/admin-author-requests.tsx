"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import {
  CheckIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  UserCheckIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  AdminApiError,
  decideAdminAuthorRequest,
  fetchAdminAuthorRequests,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import {
  formatModDateTime,
  getInitials,
} from "@/features/moderation/mod-format"
import type { AdminAuthorRequest } from "@/lib/contracts/admin"
import type { AuthorRequestStatus } from "@/lib/contracts/takedown"

const PAGE_LIMIT = 20
const MAX_REASON_LENGTH = 500
const NEXT_PATH = "/admin/nguoi-dung"

function getRequestStatusLabel(status: AuthorRequestStatus): string {
  if (status === "approved") return t("admin.authorRequests.statusApproved")
  if (status === "rejected") return t("admin.authorRequests.statusRejected")
  return t("admin.authorRequests.statusPending")
}

export function AdminAuthorRequests() {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [statusFilter, setStatusFilter] =
    React.useState<AuthorRequestStatus>("pending")
  const [actionError, setActionError] = React.useState<
    AdminApiError | Error | null
  >(null)

  const [approveTarget, setApproveTarget] =
    React.useState<AdminAuthorRequest | null>(null)
  const [rejectTarget, setRejectTarget] =
    React.useState<AdminAuthorRequest | null>(null)
  const [rejectReason, setRejectReason] = React.useState("")
  const [rejectValidationError, setRejectValidationError] = React.useState<
    string | null
  >(null)
  const [rejectServerError, setRejectServerError] = React.useState<
    AdminApiError | Error | null
  >(null)

  const requestsQuery = useInfiniteQuery({
    queryKey: ["admin", "author-requests", statusFilter] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchAdminAuthorRequests({
        status: statusFilter,
        cursor: pageParam,
        limit: PAGE_LIMIT,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: shouldRetryAdminQuery,
  })

  React.useEffect(() => {
    if (
      requestsQuery.error instanceof AdminApiError &&
      requestsQuery.error.isUnauthenticated
    ) {
      router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
    }
  }, [requestsQuery.error, router])

  const decisionMutation = useMutation({
    mutationFn: ({
      request,
      approve,
      reason,
    }: {
      request: AdminAuthorRequest
      approve: boolean
      reason: string | null
    }) => decideAdminAuthorRequest(request.id, { approve, reason }),
    onSuccess: (_data, variables) => {
      setActionError(null)
      setRejectServerError(null)
      setApproveTarget(null)
      setRejectTarget(null)
      setRejectReason("")
      setRejectValidationError(null)
      notify.success(
        variables.approve
          ? t("admin.authorRequests.toasts.approved", {
              name: variables.request.user.displayName,
            })
          : t("admin.authorRequests.toasts.rejected", {
              name: variables.request.user.displayName,
            })
      )
      void queryClient.invalidateQueries({
        queryKey: ["admin", "author-requests"],
      })
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
    },
    onError: (error, variables) => {
      if (error instanceof AdminApiError && error.isUnauthenticated) {
        router.replace(`/dang-nhap?next=${encodeURIComponent(NEXT_PATH)}`)
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error(t("admin.errors.decideAuthorRequest"))
      if (variables.approve) {
        setApproveTarget(null)
        setActionError(err)
        notify.error(err.message)
      } else {
        setRejectServerError(err)
        if (error instanceof AdminApiError && error.isRateLimited) {
          notify.warning(err.message)
        }
      }
    },
  })

  const items = React.useMemo(
    () => requestsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [requestsQuery.data]
  )

  const trimmedReason = rejectReason.trim()
  const reasonCharCount = [...trimmedReason].length
  const isReasonOverLimit = reasonCharCount > MAX_REASON_LENGTH

  const handleRejectSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!rejectTarget || decisionMutation.isPending) return

    if (trimmedReason.length === 0) {
      setRejectValidationError(t("admin.authorRequests.rejectDialog.reasonRequired"))
      return
    }
    if (isReasonOverLimit) {
      setRejectValidationError(t("admin.authorRequests.rejectDialog.reasonTooLong"))
      return
    }

    setRejectValidationError(null)
    setRejectServerError(null)
    decisionMutation.mutate({
      request: rejectTarget,
      approve: false,
      reason: trimmedReason,
    })
  }

  const isActionMfa =
    actionError instanceof AdminApiError && actionError.isMfaRequired
  const isRejectMfa =
    rejectServerError instanceof AdminApiError &&
    rejectServerError.isMfaRequired

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
        <Select
          value={statusFilter}
          onValueChange={(value) =>
            setStatusFilter(value as AuthorRequestStatus)
          }
        >
          <SelectTrigger
            aria-label={t("admin.authorRequests.filterStatusLabel")}
            className="min-h-9 min-w-44 bg-background"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">
              {t("admin.authorRequests.statusPending")}
            </SelectItem>
            <SelectItem value="approved">
              {t("admin.authorRequests.statusApproved")}
            </SelectItem>
            <SelectItem value="rejected">
              {t("admin.authorRequests.statusRejected")}
            </SelectItem>
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9"
          disabled={requestsQuery.isFetching}
          onClick={() => void requestsQuery.refetch()}
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={cn(
              "size-3.5",
              requestsQuery.isFetching && "animate-spin"
            )}
          />
          <span>{t("admin.users.refresh")}</span>
        </Button>
      </div>

      {actionError ? (
        <InlineAlert
          variant={isActionMfa ? "warning" : "error"}
          description={actionError.message}
          dismissible
          onDismiss={() => setActionError(null)}
          action={
            isActionMfa ? (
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

      {requestsQuery.isLoading ? (
        <AdminListSkeleton count={3} />
      ) : requestsQuery.isError ? (
        requestsQuery.error instanceof AdminApiError &&
        requestsQuery.error.isMfaRequired ? (
          <AdminMfaState nextPath={NEXT_PATH} />
        ) : (
          <ErrorState
            code={
              requestsQuery.error instanceof AdminApiError
                ? requestsQuery.error.problem.code
                : "INTERNAL"
            }
            message={
              requestsQuery.error instanceof Error
                ? requestsQuery.error.message
                : t("admin.errors.loadAuthorRequests")
            }
            requestId={
              requestsQuery.error instanceof AdminApiError
                ? requestsQuery.error.problem.requestId
                : undefined
            }
            retryAfter={
              requestsQuery.error instanceof AdminApiError
                ? requestsQuery.error.problem.retryAfter
                : undefined
            }
            onRetry={() => void requestsQuery.refetch()}
          />
        )
      ) : items.length === 0 ? (
        <EmptyState
          icon={<UserCheckIcon className="size-5" />}
          title={
            statusFilter === "pending"
              ? t("admin.authorRequests.emptyPendingTitle")
              : t("admin.authorRequests.emptyFilteredTitle")
          }
          description={
            statusFilter === "pending"
              ? t("admin.authorRequests.emptyPendingDesc")
              : t("admin.authorRequests.emptyFilteredDesc")
          }
        />
      ) : (
        <div className="space-y-3">
          <p
            aria-live="polite"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("admin.authorRequests.resultCount", {
              count: formatNumber(items.length),
            })}
          </p>

          <div className="space-y-3">
            {items.map((item) => (
              <article
                key={item.id}
                data-testid={`admin-author-request-${item.id}`}
                className="space-y-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar className="size-10 shrink-0 border border-border">
                      {item.user.avatarUrl ? (
                        <AvatarImage
                          src={item.user.avatarUrl}
                          alt={item.user.displayName}
                        />
                      ) : null}
                      <AvatarFallback className="text-xs font-semibold">
                        {getInitials(item.user.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {item.user.displayName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        @{item.user.username}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        item.status === "approved"
                          ? "secondary"
                          : item.status === "rejected"
                            ? "destructive"
                            : "outline"
                      }
                      className="text-xs"
                    >
                      {getRequestStatusLabel(item.status)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {t("admin.authorRequests.submittedAt", {
                        time: formatModDateTime(item.createdAt),
                      })}
                    </span>
                  </div>
                </div>

                <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-3">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("admin.authorRequests.messageLabel")}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                    {item.message}
                  </p>
                </div>

                {item.reason ? (
                  <div className="space-y-1 rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("admin.authorRequests.reasonLabel")}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                      {item.reason}
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    {item.decidedAt ? (
                      <span>
                        {t("admin.authorRequests.decidedAt", {
                          time: formatModDateTime(item.decidedAt),
                        })}
                      </span>
                    ) : null}
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="min-h-9 px-2"
                    >
                      <Link href={`/mod/nguoi-dung/${item.user.id}`}>
                        <span>{t("admin.users.modProfileLink")}</span>
                        <ExternalLinkIcon
                          aria-hidden="true"
                          className="size-3.5"
                        />
                      </Link>
                    </Button>
                  </div>

                  {item.status === "pending" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9"
                        disabled={decisionMutation.isPending}
                        aria-label={t("admin.authorRequests.rejectButtonAria", {
                          name: item.user.displayName,
                        })}
                        onClick={() => {
                          setRejectTarget(item)
                          setRejectReason("")
                          setRejectValidationError(null)
                          setRejectServerError(null)
                        }}
                      >
                        <XIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("admin.authorRequests.rejectButton")}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        className="min-h-9"
                        disabled={decisionMutation.isPending}
                        aria-label={t(
                          "admin.authorRequests.approveButtonAria",
                          {
                            name: item.user.displayName,
                          }
                        )}
                        onClick={() => setApproveTarget(item)}
                      >
                        <CheckIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("admin.authorRequests.approveButton")}</span>
                      </Button>
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>

          {requestsQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                loading={requestsQuery.isFetchingNextPage}
                onClick={() => void requestsQuery.fetchNextPage()}
              >
                {requestsQuery.isFetchingNextPage
                  ? t("admin.authorRequests.loadingMore")
                  : t("admin.authorRequests.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {/* Approve ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(approveTarget)}
        onOpenChange={(open) => {
          if (!open && !decisionMutation.isPending) {
            setApproveTarget(null)
          }
        }}
        title={
          approveTarget
            ? t("admin.authorRequests.approveDialog.title", {
                name: approveTarget.user.displayName,
              })
            : ""
        }
        description={
          approveTarget
            ? t("admin.authorRequests.approveDialog.description", {
                name: approveTarget.user.displayName,
              })
            : ""
        }
        confirmLabel={t("admin.authorRequests.approveDialog.confirm")}
        loading={decisionMutation.isPending}
        onConfirm={() => {
          if (!approveTarget) return
          decisionMutation.mutate({
            request: approveTarget,
            approve: true,
            reason: null,
          })
        }}
      />

      {/* Reject Dialog with required reason (1-500 chars) */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open && !decisionMutation.isPending) {
            setRejectTarget(null)
            setRejectReason("")
            setRejectValidationError(null)
            setRejectServerError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {rejectTarget
                ? t("admin.authorRequests.rejectDialog.title", {
                    name: rejectTarget.user.displayName,
                  })
                : ""}
            </DialogTitle>
            <DialogDescription>
              {t("admin.authorRequests.rejectDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRejectSubmit} className="space-y-4" noValidate>
            <FormField
              label={t("admin.authorRequests.rejectDialog.reasonLabel")}
              required
              error={rejectValidationError ?? undefined}
              counter={{ current: reasonCharCount, max: MAX_REASON_LENGTH }}
            >
              <Textarea
                value={rejectReason}
                onChange={(event) => {
                  setRejectReason(event.target.value)
                  if (rejectValidationError) setRejectValidationError(null)
                }}
                placeholder={t(
                  "admin.authorRequests.rejectDialog.reasonPlaceholder"
                )}
                rows={4}
                disabled={decisionMutation.isPending}
                className={cn(
                  "min-h-24 bg-background",
                  isReasonOverLimit && "border-destructive-border"
                )}
              />
            </FormField>

            {rejectServerError ? (
              <InlineAlert
                variant={isRejectMfa ? "warning" : "error"}
                description={rejectServerError.message}
                action={
                  isRejectMfa ? (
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

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={decisionMutation.isPending}
                onClick={() => {
                  setRejectTarget(null)
                  setRejectReason("")
                  setRejectValidationError(null)
                  setRejectServerError(null)
                }}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                loading={decisionMutation.isPending}
              >
                {t("admin.authorRequests.rejectDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
