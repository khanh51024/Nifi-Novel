"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  BanIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { TextInput } from "@/components/common/text-input"
import { formatDate, formatNumber, t } from "@/components/i18n/t"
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
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  ADMIN_CONFIG_QUERY_KEYS,
  createAdminBannedTerm,
  deleteAdminBannedTerm,
  fetchAdminBannedTerms,
  updateAdminBannedTerm,
  type BannedTermMatchType,
} from "@/features/admin/config/admin-config-api"
import {
  AdminApiError,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import type { BannedTerm } from "@/lib/contracts/admin"

type LevelFilter = "all" | "block" | "review"

interface BannedTermFormErrors {
  term?: string
  form?: string
}

export function BannedTermsTab() {
  const queryClient = useQueryClient()

  const termsQuery = useQuery({
    queryKey: ADMIN_CONFIG_QUERY_KEYS.bannedTerms,
    queryFn: ({ signal }) => fetchAdminBannedTerms(signal),
    retry: shouldRetryAdminQuery,
  })

  const [search, setSearch] = React.useState("")
  const [levelFilter, setLevelFilter] = React.useState<LevelFilter>("all")

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingTerm, setEditingTerm] = React.useState<BannedTerm | null>(null)
  const [termValue, setTermValue] = React.useState("")
  const [levelValue, setLevelValue] = React.useState<"block" | "review">(
    "block"
  )
  const [matchTypeValue, setMatchTypeValue] =
    React.useState<BannedTermMatchType>("word")
  const [errors, setErrors] = React.useState<BannedTermFormErrors>({})
  const [deleteTarget, setDeleteTarget] = React.useState<BannedTerm | null>(
    null
  )
  const [mfaRequired, setMfaRequired] = React.useState(false)

  const termRef = React.useRef<HTMLInputElement>(null)
  const levelSelectId = React.useId()
  const matchTypeSelectId = React.useId()

  const openCreateDialog = () => {
    setEditingTerm(null)
    setTermValue("")
    setLevelValue("block")
    setMatchTypeValue("word")
    setErrors({})
    setDialogOpen(true)
  }

  const openEditDialog = (item: BannedTerm) => {
    setEditingTerm(item)
    setTermValue(item.term)
    setLevelValue(item.level)
    setMatchTypeValue(item.matchType)
    setErrors({})
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (payload: {
      id: number | null
      term: string
      level: "block" | "review"
      matchType: BannedTermMatchType
    }) => {
      if (payload.id === null) {
        return createAdminBannedTerm({
          term: payload.term,
          level: payload.level,
          matchType: payload.matchType,
        })
      }
      return updateAdminBannedTerm(payload.id, {
        term: payload.term,
        level: payload.level,
        matchType: payload.matchType,
      })
    },
    onSuccess: (saved, variables) => {
      setDialogOpen(false)
      setErrors({})
      notify.success(
        variables.id === null
          ? t("admin.config.toasts.bannedTermCreated", { term: saved.term })
          : t("admin.config.toasts.bannedTermUpdated", { term: saved.term })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.bannedTerms,
      })
    },
    onError: (error) => {
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setDialogOpen(false)
          setMfaRequired(true)
          return
        }
        const message = error.problem.detail ?? error.message
        setErrors((prev) => ({ ...prev, form: message }))
        notify.error(message, { requestId: error.problem.requestId })
      } else {
        const fallback = t("admin.errors.saveBannedTerm")
        setErrors((prev) => ({ ...prev, form: fallback }))
        notify.error(fallback)
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (item: BannedTerm) => deleteAdminBannedTerm(item.id),
    onSuccess: (_data, item) => {
      setDeleteTarget(null)
      notify.success(
        t("admin.config.toasts.bannedTermDeleted", { term: item.term })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.bannedTerms,
      })
    },
    onError: (error) => {
      setDeleteTarget(null)
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setMfaRequired(true)
          return
        }
        notify.error(error.problem.detail ?? error.message, {
          requestId: error.problem.requestId,
        })
      } else {
        notify.error(t("admin.errors.deleteBannedTerm"))
      }
    },
  })

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saveMutation.isPending) return

    const trimmed = termValue.trim()
    const length = [...trimmed].length
    if (length === 0) {
      setErrors({ term: t("admin.config.bannedTerms.validation.termRequired") })
      termRef.current?.focus()
      return
    }
    if (length > 100) {
      setErrors({ term: t("admin.config.bannedTerms.validation.termTooLong") })
      termRef.current?.focus()
      return
    }

    setErrors({})
    saveMutation.mutate({
      id: editingTerm?.id ?? null,
      term: trimmed,
      level: levelValue,
      matchType: matchTypeValue,
    })
  }

  if (
    mfaRequired ||
    (termsQuery.error instanceof AdminApiError &&
      termsQuery.error.isMfaRequired)
  ) {
    return <AdminMfaState nextPath="/admin/cau-hinh" />
  }

  if (termsQuery.isLoading) {
    return <AdminListSkeleton count={4} />
  }

  if (termsQuery.error) {
    const problem =
      termsQuery.error instanceof AdminApiError
        ? termsQuery.error.problem
        : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={
          termsQuery.error instanceof Error
            ? termsQuery.error.message
            : t("admin.errors.loadBannedTerms")
        }
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={() => void termsQuery.refetch()}
      />
    )
  }

  const allTerms = termsQuery.data ?? []
  const queryLower = search.trim().toLowerCase()
  const filteredTerms = allTerms.filter((item) => {
    if (levelFilter !== "all" && item.level !== levelFilter) return false
    if (queryLower.length > 0 && !item.term.toLowerCase().includes(queryLower)) {
      return false
    }
    return true
  })

  const hasFilters = queryLower.length > 0 || levelFilter !== "all"

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="min-w-0 flex-1 sm:min-w-56">
          <FormField label={t("admin.config.bannedTerms.searchLabel")}>
            <TextInput
              type="search"
              value={search}
              placeholder={t("admin.config.bannedTerms.searchPlaceholder")}
              onChange={(event) => setSearch(event.target.value)}
            />
          </FormField>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={levelFilter}
            onValueChange={(value) => setLevelFilter(value as LevelFilter)}
          >
            <SelectTrigger
              aria-label={t("admin.config.bannedTerms.levelFilterLabel")}
              className="min-h-9 min-w-40 bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t("admin.config.bannedTerms.levelAll")}
              </SelectItem>
              <SelectItem value="block">
                {t("admin.config.bannedTerms.levelBlock")}
              </SelectItem>
              <SelectItem value="review">
                {t("admin.config.bannedTerms.levelReview")}
              </SelectItem>
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={termsQuery.isFetching && !termsQuery.isLoading}
            onClick={() => void termsQuery.refetch()}
            className="min-h-9"
          >
            <RefreshCwIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.refresh")}</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={openCreateDialog}
            className="min-h-9"
          >
            <PlusIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.bannedTerms.addButton")}</span>
          </Button>
        </div>
      </div>

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {t("admin.config.bannedTerms.resultCount", {
          count: formatNumber(filteredTerms.length),
        })}
      </p>

      {filteredTerms.length === 0 ? (
        <EmptyState
          icon={<BanIcon className="size-5" />}
          title={
            hasFilters
              ? t("admin.config.bannedTerms.emptyFilteredTitle")
              : t("admin.config.bannedTerms.emptyTitle")
          }
          description={
            hasFilters
              ? t("admin.config.bannedTerms.emptyFilteredDesc")
              : t("admin.config.bannedTerms.emptyDesc")
          }
          action={
            hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch("")
                  setLevelFilter("all")
                }}
              >
                {t("admin.users.clearFilters")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={openCreateDialog}
              >
                <PlusIcon aria-hidden="true" className="size-4" />
                <span>{t("admin.config.bannedTerms.addButton")}</span>
              </Button>
            )
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              {t("admin.config.bannedTerms.tableCaption")}
            </caption>
            <thead className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t("admin.config.bannedTerms.columns.term")}
                </th>
                <th scope="col" className="px-3 py-3">
                  {t("admin.config.bannedTerms.columns.level")}
                </th>
                <th scope="col" className="hidden px-3 py-3 sm:table-cell">
                  {t("admin.config.bannedTerms.columns.matchType")}
                </th>
                <th scope="col" className="hidden px-3 py-3 md:table-cell">
                  {t("admin.config.bannedTerms.columns.createdAt")}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {t("admin.config.bannedTerms.columns.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredTerms.map((item) => (
                <tr
                  key={item.id}
                  data-testid={`admin-banned-term-${item.id}`}
                  className="hover:bg-muted/30"
                >
                  <td className="max-w-xs px-4 py-3 font-medium break-words text-foreground">
                    <span>{item.term}</span>
                    <div className="mt-1 sm:hidden">
                      <Badge variant="outline" className="h-5 text-[11px]">
                        {t(
                          `admin.config.bannedTerms.matchTypes.${item.matchType}`
                        )}
                      </Badge>
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <Badge
                      variant={
                        item.level === "block" ? "destructive" : "secondary"
                      }
                    >
                      {item.level === "block"
                        ? t("admin.config.bannedTerms.levelBlock")
                        : t("admin.config.bannedTerms.levelReview")}
                    </Badge>
                  </td>
                  <td className="hidden px-3 py-3 whitespace-nowrap sm:table-cell">
                    <Badge variant="outline">
                      {t(
                        `admin.config.bannedTerms.matchTypes.${item.matchType}`
                      )}
                    </Badge>
                  </td>
                  <td className="hidden px-3 py-3 whitespace-nowrap text-xs text-muted-foreground md:table-cell">
                    {formatDate(item.createdAt, {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t(
                          "admin.config.bannedTerms.editButtonAria",
                          { term: item.term }
                        )}
                        onClick={() => openEditDialog(item)}
                        className="min-h-9"
                      >
                        <PencilIcon aria-hidden="true" className="size-3.5" />
                        <span className="hidden sm:inline">
                          {t("admin.config.bannedTerms.editButton")}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t(
                          "admin.config.bannedTerms.deleteButtonAria",
                          { term: item.term }
                        )}
                        onClick={() => setDeleteTarget(item)}
                        className="min-h-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2Icon aria-hidden="true" className="size-3.5" />
                        <span className="hidden sm:inline">
                          {t("admin.config.bannedTerms.deleteButton")}
                        </span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingTerm
                ? t("admin.config.bannedTerms.form.editTitle")
                : t("admin.config.bannedTerms.form.createTitle")}
            </DialogTitle>
            <DialogDescription>
              {editingTerm
                ? t("admin.config.bannedTerms.form.editDesc")
                : t("admin.config.bannedTerms.form.createDesc")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {errors.form ? (
              <InlineAlert variant="error" description={errors.form} />
            ) : null}

            <FormField
              label={t("admin.config.bannedTerms.form.termLabel")}
              required
              hint={t("admin.config.bannedTerms.form.termHint")}
              error={errors.term}
            >
              <TextInput
                ref={termRef}
                value={termValue}
                placeholder={t("admin.config.bannedTerms.form.termPlaceholder")}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  setTermValue(event.target.value)
                  if (errors.term) setErrors((prev) => ({ ...prev, term: undefined }))
                }}
              />
            </FormField>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={levelSelectId} className="text-sm font-medium">
                <span>{t("admin.config.bannedTerms.form.levelLabel")}</span>
                <span className="ml-1 font-normal text-muted-foreground">
                  {t("common.form.requiredMark")}
                </span>
              </Label>
              <Select
                value={levelValue}
                onValueChange={(value) =>
                  setLevelValue(value as "block" | "review")
                }
                disabled={saveMutation.isPending}
              >
                <SelectTrigger
                  id={levelSelectId}
                  className="min-h-9 w-full bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">
                    {t("admin.config.bannedTerms.levelBlock")}
                  </SelectItem>
                  <SelectItem value="review">
                    {t("admin.config.bannedTerms.levelReview")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor={matchTypeSelectId}
                className="text-sm font-medium"
              >
                <span>{t("admin.config.bannedTerms.form.matchTypeLabel")}</span>
                <span className="ml-1 font-normal text-muted-foreground">
                  {t("common.form.requiredMark")}
                </span>
              </Label>
              <Select
                value={matchTypeValue}
                onValueChange={(value) =>
                  setMatchTypeValue(value as BannedTermMatchType)
                }
                disabled={saveMutation.isPending}
              >
                <SelectTrigger
                  id={matchTypeSelectId}
                  className="min-h-9 w-full bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="word">
                    {t("admin.config.bannedTerms.matchTypes.word")}
                  </SelectItem>
                  <SelectItem value="substring">
                    {t("admin.config.bannedTerms.matchTypes.substring")}
                  </SelectItem>
                  <SelectItem value="regex">
                    {t("admin.config.bannedTerms.matchTypes.regex")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={() => setDialogOpen(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={saveMutation.isPending}
              >
                {editingTerm
                  ? t("admin.config.bannedTerms.form.submitEdit")
                  : t("admin.config.bannedTerms.form.submitCreate")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        destructive
        loading={deleteMutation.isPending}
        title={t("admin.config.bannedTerms.deleteDialog.title", {
          term: deleteTarget?.term ?? "",
        })}
        description={t("admin.config.bannedTerms.deleteDialog.description")}
        confirmLabel={t("admin.config.bannedTerms.deleteDialog.confirm")}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget)
          }
        }}
      />
    </div>
  )
}
