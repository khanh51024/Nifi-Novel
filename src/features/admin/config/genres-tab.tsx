"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  TagIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { TextInput, Textarea } from "@/components/common/text-input"
import { formatNumber, t } from "@/components/i18n/t"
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
  ADMIN_CONFIG_QUERY_KEYS,
  createAdminGenre,
  deleteAdminGenre,
  fetchAdminGenres,
  updateAdminGenre,
} from "@/features/admin/config/admin-config-api"
import {
  AdminApiError,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import type { AdminGenre } from "@/lib/contracts/admin"
import { genreSlugSchema } from "@/lib/contracts/catalog"

function slugifyGenreName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

interface GenreFormErrors {
  name?: string
  slug?: string
  description?: string
  sortOrder?: string
  form?: string
}

export function GenresTab() {
  const queryClient = useQueryClient()

  const genresQuery = useQuery({
    queryKey: ADMIN_CONFIG_QUERY_KEYS.genres,
    queryFn: ({ signal }) => fetchAdminGenres(signal),
    retry: shouldRetryAdminQuery,
  })

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingGenre, setEditingGenre] = React.useState<AdminGenre | null>(
    null
  )
  const [slugTouched, setSlugTouched] = React.useState(false)
  const [name, setName] = React.useState("")
  const [slug, setSlug] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [sortOrder, setSortOrder] = React.useState("0")
  const [errors, setErrors] = React.useState<GenreFormErrors>({})
  const [tabAlert, setTabAlert] = React.useState<string | null>(null)
  const [mfaRequired, setMfaRequired] = React.useState(false)
  const [deleteTarget, setDeleteTarget] = React.useState<AdminGenre | null>(
    null
  )

  const nameRef = React.useRef<HTMLInputElement>(null)
  const slugRef = React.useRef<HTMLInputElement>(null)
  const descriptionRef = React.useRef<HTMLTextAreaElement>(null)
  const sortOrderRef = React.useRef<HTMLInputElement>(null)

  const openCreateDialog = () => {
    setEditingGenre(null)
    setSlugTouched(false)
    setName("")
    setSlug("")
    setDescription("")
    setSortOrder("0")
    setErrors({})
    setDialogOpen(true)
  }

  const openEditDialog = (genre: AdminGenre) => {
    setEditingGenre(genre)
    setSlugTouched(true)
    setName(genre.name)
    setSlug(genre.slug)
    setDescription(genre.description ?? "")
    setSortOrder(String(genre.sortOrder))
    setErrors({})
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: async (payload: {
      id: number | null
      name: string
      slug: string
      description: string | null
      sortOrder: number
    }) => {
      if (payload.id === null) {
        return createAdminGenre({
          name: payload.name,
          slug: payload.slug,
          description: payload.description,
          sortOrder: payload.sortOrder,
        })
      }
      return updateAdminGenre(payload.id, {
        name: payload.name,
        slug: payload.slug,
        description: payload.description,
        sortOrder: payload.sortOrder,
      })
    },
    onSuccess: (saved, variables) => {
      setDialogOpen(false)
      setErrors({})
      setTabAlert(null)
      notify.success(
        variables.id === null
          ? t("admin.config.toasts.genreCreated", { name: saved.name })
          : t("admin.config.toasts.genreUpdated", { name: saved.name })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.genres,
      })
    },
    onError: (error) => {
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setDialogOpen(false)
          setMfaRequired(true)
          return
        }
        const message = error.isConflict
          ? (error.problem.detail ?? t("admin.config.genres.conflictInUse"))
          : (error.problem.detail ?? error.message)
        setErrors((prev) => ({ ...prev, form: message }))
        notify.error(message, { requestId: error.problem.requestId })
      } else {
        const fallback = t("admin.errors.saveGenre")
        setErrors((prev) => ({ ...prev, form: fallback }))
        notify.error(fallback)
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (genre: AdminGenre) => deleteAdminGenre(genre.id),
    onSuccess: (_data, genre) => {
      setDeleteTarget(null)
      setTabAlert(null)
      notify.success(t("admin.config.toasts.genreDeleted", { name: genre.name }))
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.genres,
      })
    },
    onError: (error) => {
      setDeleteTarget(null)
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setMfaRequired(true)
          return
        }
        const message = error.isConflict
          ? (error.problem.detail ?? t("admin.config.genres.conflictInUse"))
          : (error.problem.detail ?? error.message)
        setTabAlert(message)
        notify.error(message, { requestId: error.problem.requestId })
      } else {
        const fallback = t("admin.errors.deleteGenre")
        setTabAlert(fallback)
        notify.error(fallback)
      }
    },
  })

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saveMutation.isPending) return

    const trimmedName = name.trim()
    const trimmedSlug = slug.trim().toLowerCase()
    const trimmedDesc = description.trim()
    const parsedOrder = Number(sortOrder.trim())

    const nextErrors: GenreFormErrors = {}
    if ([...trimmedName].length < 1 || [...trimmedName].length > 60) {
      nextErrors.name = t("admin.config.genres.validation.nameRequired")
    }
    if (!genreSlugSchema.safeParse(trimmedSlug).success) {
      nextErrors.slug = t("admin.config.genres.validation.slugInvalid")
    }
    if ([...trimmedDesc].length > 500) {
      nextErrors.description = t(
        "admin.config.genres.validation.descriptionTooLong"
      )
    }
    if (
      sortOrder.trim().length === 0 ||
      !Number.isInteger(parsedOrder) ||
      parsedOrder < -32768 ||
      parsedOrder > 32767
    ) {
      nextErrors.sortOrder = t(
        "admin.config.genres.validation.sortOrderInvalid"
      )
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      if (nextErrors.name) nameRef.current?.focus()
      else if (nextErrors.slug) slugRef.current?.focus()
      else if (nextErrors.description) descriptionRef.current?.focus()
      else if (nextErrors.sortOrder) sortOrderRef.current?.focus()
      return
    }

    setErrors({})
    saveMutation.mutate({
      id: editingGenre?.id ?? null,
      name: trimmedName,
      slug: trimmedSlug,
      description: trimmedDesc.length > 0 ? trimmedDesc : null,
      sortOrder: parsedOrder,
    })
  }

  if (
    mfaRequired ||
    (genresQuery.error instanceof AdminApiError &&
      genresQuery.error.isMfaRequired)
  ) {
    return <AdminMfaState nextPath="/admin/cau-hinh" />
  }

  if (genresQuery.isLoading) {
    return <AdminListSkeleton count={4} />
  }

  if (genresQuery.error) {
    const problem =
      genresQuery.error instanceof AdminApiError
        ? genresQuery.error.problem
        : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={
          genresQuery.error instanceof Error
            ? genresQuery.error.message
            : t("admin.errors.loadGenres")
        }
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={() => void genresQuery.refetch()}
      />
    )
  }

  const genres = [...(genresQuery.data ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi-VN")
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {t("admin.config.genres.resultCount", {
            count: formatNumber(genres.length),
          })}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={genresQuery.isFetching && !genresQuery.isLoading}
            onClick={() => void genresQuery.refetch()}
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
            <span>{t("admin.config.genres.addButton")}</span>
          </Button>
        </div>
      </div>

      {tabAlert ? (
        <InlineAlert
          variant="error"
          description={tabAlert}
          dismissible
          onDismiss={() => setTabAlert(null)}
        />
      ) : null}

      {genres.length === 0 ? (
        <EmptyState
          icon={<TagIcon className="size-5" />}
          title={t("admin.config.genres.emptyTitle")}
          description={t("admin.config.genres.emptyDesc")}
          action={
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={openCreateDialog}
            >
              <PlusIcon aria-hidden="true" className="size-4" />
              <span>{t("admin.config.genres.addButton")}</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {genres.map((genre) => (
            <article
              key={genre.id}
              data-testid={`admin-genre-${genre.slug}`}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {genre.name}
                  </h3>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    {genre.slug}
                  </code>
                  <Badge variant="outline" className="h-5 tabular-nums">
                    {t("admin.config.genres.sortOrderLabel", {
                      order: formatNumber(genre.sortOrder),
                    })}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {genre.description ?? t("admin.config.genres.noDescription")}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t("admin.config.genres.editButtonAria", {
                    name: genre.name,
                  })}
                  onClick={() => openEditDialog(genre)}
                  className="min-h-9"
                >
                  <PencilIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("admin.config.genres.editButton")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t("admin.config.genres.deleteButtonAria", {
                    name: genre.name,
                  })}
                  onClick={() => setDeleteTarget(genre)}
                  className="min-h-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2Icon aria-hidden="true" className="size-3.5" />
                  <span>{t("admin.config.genres.deleteButton")}</span>
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingGenre
                ? t("admin.config.genres.form.editTitle")
                : t("admin.config.genres.form.createTitle")}
            </DialogTitle>
            <DialogDescription>
              {editingGenre
                ? t("admin.config.genres.form.editDesc")
                : t("admin.config.genres.form.createDesc")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {errors.form ? (
              <InlineAlert variant="error" description={errors.form} />
            ) : null}

            <FormField
              label={t("admin.config.genres.form.nameLabel")}
              required
              error={errors.name}
            >
              <TextInput
                ref={nameRef}
                value={name}
                placeholder={t("admin.config.genres.form.namePlaceholder")}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  const nextName = event.target.value
                  setName(nextName)
                  if (!editingGenre && !slugTouched) {
                    setSlug(slugifyGenreName(nextName))
                  }
                  if (errors.name) {
                    setErrors((prev) => ({ ...prev, name: undefined }))
                  }
                }}
              />
            </FormField>

            <FormField
              label={t("admin.config.genres.form.slugLabel")}
              required
              hint={t("admin.config.genres.form.slugHint")}
              error={errors.slug}
            >
              <TextInput
                ref={slugRef}
                value={slug}
                placeholder={t("admin.config.genres.form.slugPlaceholder")}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  setSlugTouched(true)
                  setSlug(event.target.value)
                  if (errors.slug) {
                    setErrors((prev) => ({ ...prev, slug: undefined }))
                  }
                }}
                className="font-mono"
              />
            </FormField>

            <FormField
              label={t("admin.config.genres.form.descriptionLabel")}
              requirementHint="optional"
              error={errors.description}
              counter={{ current: [...description.trim()].length, max: 500 }}
            >
              <Textarea
                ref={descriptionRef}
                autoResize={false}
                rows={3}
                value={description}
                placeholder={t(
                  "admin.config.genres.form.descriptionPlaceholder"
                )}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  setDescription(event.target.value)
                  if (errors.description) {
                    setErrors((prev) => ({ ...prev, description: undefined }))
                  }
                }}
              />
            </FormField>

            <FormField
              label={t("admin.config.genres.form.sortOrderLabel")}
              required
              hint={t("admin.config.genres.form.sortOrderHint")}
              error={errors.sortOrder}
            >
              <TextInput
                ref={sortOrderRef}
                type="number"
                inputMode="numeric"
                min={-32768}
                max={32767}
                step={1}
                value={sortOrder}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  setSortOrder(event.target.value)
                  if (errors.sortOrder) {
                    setErrors((prev) => ({ ...prev, sortOrder: undefined }))
                  }
                }}
              />
            </FormField>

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
                {editingGenre
                  ? t("admin.config.genres.form.submitEdit")
                  : t("admin.config.genres.form.submitCreate")}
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
        title={t("admin.config.genres.deleteDialog.title", {
          name: deleteTarget?.name ?? "",
        })}
        description={t("admin.config.genres.deleteDialog.description")}
        confirmLabel={t("admin.config.genres.deleteDialog.confirm")}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget)
          }
        }}
      />
    </div>
  )
}
