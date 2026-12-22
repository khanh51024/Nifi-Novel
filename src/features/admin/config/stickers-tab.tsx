"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  StickerIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FileDrop } from "@/components/common/file-drop"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { TextInput } from "@/components/common/text-input"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  ADMIN_CONFIG_QUERY_KEYS,
  deleteAdminSticker,
  fetchAdminStickers,
  updateAdminSticker,
  uploadAdminSticker,
} from "@/features/admin/config/admin-config-api"
import {
  AdminApiError,
  shouldRetryAdminQuery,
} from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import { StickerImage } from "@/features/comments/sticker-image"
import type { AdminSticker } from "@/lib/contracts/admin"
import { STICKER_MAX_BYTES, STICKER_MIME } from "@/lib/schemas/admin"

interface StickerFormErrors {
  pack?: string
  name?: string
  file?: string
  form?: string
}

export function StickersTab() {
  const queryClient = useQueryClient()
  const packListId = React.useId()

  const stickersQuery = useQuery({
    queryKey: ADMIN_CONFIG_QUERY_KEYS.stickers,
    queryFn: ({ signal }) => fetchAdminStickers(signal),
    retry: shouldRetryAdminQuery,
  })

  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [uploadPack, setUploadPack] = React.useState("")
  const [uploadName, setUploadName] = React.useState("")
  const [uploadFile, setUploadFile] = React.useState<File | null>(null)
  const [uploadErrors, setUploadErrors] = React.useState<StickerFormErrors>({})

  const [editTarget, setEditTarget] = React.useState<AdminSticker | null>(null)
  const [editPack, setEditPack] = React.useState("")
  const [editName, setEditName] = React.useState("")
  const [editErrors, setEditErrors] = React.useState<StickerFormErrors>({})

  const [deleteTarget, setDeleteTarget] = React.useState<AdminSticker | null>(
    null
  )
  const [togglingId, setTogglingId] = React.useState<number | null>(null)
  const [mfaRequired, setMfaRequired] = React.useState(false)

  const uploadPackRef = React.useRef<HTMLInputElement>(null)
  const uploadNameRef = React.useRef<HTMLInputElement>(null)
  const editPackRef = React.useRef<HTMLInputElement>(null)
  const editNameRef = React.useRef<HTMLInputElement>(null)

  const previewUrl = React.useMemo(
    () => (uploadFile ? URL.createObjectURL(uploadFile) : null),
    [uploadFile]
  )

  React.useEffect(() => {
    if (!previewUrl) return
    return () => {
      URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const openUploadDialog = () => {
    setUploadPack("")
    setUploadName("")
    setUploadFile(null)
    setUploadErrors({})
    setUploadOpen(true)
  }

  const openEditDialog = (sticker: AdminSticker) => {
    setEditTarget(sticker)
    setEditPack(sticker.pack)
    setEditName(sticker.name)
    setEditErrors({})
  }

  const uploadMutation = useMutation({
    mutationFn: uploadAdminSticker,
    onSuccess: (created) => {
      setUploadOpen(false)
      setUploadFile(null)
      setUploadErrors({})
      notify.success(
        t("admin.config.toasts.stickerUploaded", { name: created.name })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.stickers,
      })
    },
    onError: (error) => {
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setUploadOpen(false)
          setMfaRequired(true)
          return
        }
        const message = error.problem.detail ?? error.message
        setUploadErrors((prev) => ({ ...prev, form: message }))
        notify.error(message, { requestId: error.problem.requestId })
      } else {
        const fallback = t("admin.errors.uploadSticker")
        setUploadErrors((prev) => ({ ...prev, form: fallback }))
        notify.error(fallback)
      }
    },
  })

  const updateMutation = useMutation({
    mutationFn: (payload: {
      id: number
      patch: { pack?: string; name?: string; isActive?: boolean }
    }) => updateAdminSticker(payload.id, payload.patch),
    onSuccess: (updated) => {
      setEditTarget(null)
      setEditErrors({})
      notify.success(
        t("admin.config.toasts.stickerUpdated", { name: updated.name })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.stickers,
      })
    },
    onError: (error) => {
      if (error instanceof AdminApiError) {
        if (error.isMfaRequired) {
          setEditTarget(null)
          setMfaRequired(true)
          return
        }
        const message = error.problem.detail ?? error.message
        setEditErrors((prev) => ({ ...prev, form: message }))
        notify.error(message, { requestId: error.problem.requestId })
      } else {
        const fallback = t("admin.errors.updateSticker")
        setEditErrors((prev) => ({ ...prev, form: fallback }))
        notify.error(fallback)
      }
    },
    onSettled: () => {
      setTogglingId(null)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (sticker: AdminSticker) => deleteAdminSticker(sticker.id),
    onSuccess: (_data, sticker) => {
      setDeleteTarget(null)
      notify.success(
        t("admin.config.toasts.stickerDeleted", { name: sticker.name })
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.stickers,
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
        notify.error(t("admin.errors.deleteSticker"))
      }
    },
  })

  const handleUploadSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (uploadMutation.isPending) return

    const trimmedPack = uploadPack.trim()
    const trimmedName = uploadName.trim()
    const nextErrors: StickerFormErrors = {}

    if ([...trimmedPack].length < 1 || [...trimmedPack].length > 50) {
      nextErrors.pack = t("admin.config.stickers.validation.packRequired")
    }
    if ([...trimmedName].length < 1 || [...trimmedName].length > 50) {
      nextErrors.name = t("admin.config.stickers.validation.nameRequired")
    }
    if (!uploadFile) {
      nextErrors.file = t("admin.config.stickers.validation.fileRequired")
    } else if (
      uploadFile.size > STICKER_MAX_BYTES ||
      !(STICKER_MIME as readonly string[]).includes(uploadFile.type)
    ) {
      nextErrors.file = t("admin.config.stickers.validation.fileInvalid")
    }

    if (Object.keys(nextErrors).length > 0) {
      setUploadErrors(nextErrors)
      if (nextErrors.pack) uploadPackRef.current?.focus()
      else if (nextErrors.name) uploadNameRef.current?.focus()
      return
    }

    if (!uploadFile) return
    setUploadErrors({})
    uploadMutation.mutate({
      pack: trimmedPack,
      name: trimmedName,
      file: uploadFile,
    })
  }

  const handleEditSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editTarget || updateMutation.isPending) return

    const trimmedPack = editPack.trim()
    const trimmedName = editName.trim()
    const nextErrors: StickerFormErrors = {}

    if ([...trimmedPack].length < 1 || [...trimmedPack].length > 50) {
      nextErrors.pack = t("admin.config.stickers.validation.packRequired")
    }
    if ([...trimmedName].length < 1 || [...trimmedName].length > 50) {
      nextErrors.name = t("admin.config.stickers.validation.nameRequired")
    }

    if (Object.keys(nextErrors).length > 0) {
      setEditErrors(nextErrors)
      if (nextErrors.pack) editPackRef.current?.focus()
      else if (nextErrors.name) editNameRef.current?.focus()
      return
    }

    setEditErrors({})
    updateMutation.mutate({
      id: editTarget.id,
      patch: { pack: trimmedPack, name: trimmedName },
    })
  }

  if (
    mfaRequired ||
    (stickersQuery.error instanceof AdminApiError &&
      stickersQuery.error.isMfaRequired)
  ) {
    return <AdminMfaState nextPath="/admin/cau-hinh" />
  }

  if (stickersQuery.isLoading) {
    return <AdminListSkeleton count={3} />
  }

  if (stickersQuery.error) {
    const problem =
      stickersQuery.error instanceof AdminApiError
        ? stickersQuery.error.problem
        : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={
          stickersQuery.error instanceof Error
            ? stickersQuery.error.message
            : t("admin.errors.loadStickers")
        }
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={() => void stickersQuery.refetch()}
      />
    )
  }

  const stickers = stickersQuery.data ?? []
  const grouped = new Map<string, AdminSticker[]>()
  for (const sticker of stickers) {
    const list = grouped.get(sticker.pack) ?? []
    list.push(sticker)
    grouped.set(sticker.pack, list)
  }
  const packNames = [...grouped.keys()].sort((a, b) => a.localeCompare(b, "vi-VN"))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {t("admin.config.stickers.resultCount", {
            count: formatNumber(stickers.length),
            packs: formatNumber(packNames.length),
          })}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={stickersQuery.isFetching && !stickersQuery.isLoading}
            onClick={() => void stickersQuery.refetch()}
            className="min-h-9"
          >
            <RefreshCwIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.refresh")}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={openUploadDialog}
            className="min-h-9"
          >
            <PlusIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.config.stickers.uploadButton")}</span>
          </Button>
        </div>
      </div>

      <datalist id={packListId}>
        {packNames.map((pack) => (
          <option key={pack} value={pack} />
        ))}
      </datalist>

      {stickers.length === 0 ? (
        <EmptyState
          icon={<StickerIcon className="size-5" />}
          title={t("admin.config.stickers.emptyTitle")}
          description={t("admin.config.stickers.emptyDesc")}
          action={
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={openUploadDialog}
            >
              <PlusIcon aria-hidden="true" className="size-4" />
              <span>{t("admin.config.stickers.uploadButton")}</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {packNames.map((pack) => {
            const items = grouped.get(pack) ?? []
            return (
              <Card key={pack} data-testid={`sticker-pack-${pack}`}>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle className="break-words">{pack}</CardTitle>
                  <Badge variant="secondary" className="shrink-0 tabular-nums">
                    {t("admin.config.stickers.packCount", {
                      count: formatNumber(items.length),
                    })}
                  </Badge>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((sticker) => {
                      const switchId = `sticker-active-${sticker.id}`
                      return (
                        <article
                          key={sticker.id}
                          data-testid={`admin-sticker-${sticker.id}`}
                          className="flex flex-col gap-3 rounded-xl border border-border bg-background/60 p-3.5"
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex size-16 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40">
                              <StickerImage sticker={sticker} size="md" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {sticker.name}
                              </p>
                              <Badge
                                variant={
                                  sticker.isActive ? "default" : "secondary"
                                }
                              >
                                {sticker.isActive
                                  ? t("admin.config.stickers.activeBadge")
                                  : t("admin.config.stickers.hiddenBadge")}
                              </Badge>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                            <div className="flex items-center gap-2">
                              <Switch
                                id={switchId}
                                checked={sticker.isActive}
                                disabled={togglingId === sticker.id}
                                aria-label={t(
                                  "admin.config.stickers.toggleActiveAria",
                                  { name: sticker.name }
                                )}
                                onCheckedChange={(checked) => {
                                  setTogglingId(sticker.id)
                                  updateMutation.mutate({
                                    id: sticker.id,
                                    patch: { isActive: checked },
                                  })
                                }}
                              />
                              <Label
                                htmlFor={switchId}
                                className="cursor-pointer text-xs text-muted-foreground"
                              >
                                {t("admin.config.stickers.toggleActiveLabel")}
                              </Label>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={t(
                                  "admin.config.stickers.editButtonAria",
                                  { name: sticker.name }
                                )}
                                onClick={() => openEditDialog(sticker)}
                                className="min-h-9"
                              >
                                <PencilIcon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>
                                  {t("admin.config.stickers.editButton")}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={t(
                                  "admin.config.stickers.deleteButtonAria",
                                  { name: sticker.name }
                                )}
                                onClick={() => setDeleteTarget(sticker)}
                                className="min-h-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2Icon
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>
                                  {t("admin.config.stickers.deleteButton")}
                                </span>
                              </Button>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("admin.config.stickers.uploadForm.title")}
            </DialogTitle>
            <DialogDescription>
              {t("admin.config.stickers.uploadForm.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUploadSubmit} noValidate className="space-y-4">
            {uploadErrors.form ? (
              <InlineAlert variant="error" description={uploadErrors.form} />
            ) : null}

            <FormField
              label={t("admin.config.stickers.uploadForm.packLabel")}
              required
              hint={t("admin.config.stickers.uploadForm.packHint")}
              error={uploadErrors.pack}
            >
              <TextInput
                ref={uploadPackRef}
                list={packListId}
                value={uploadPack}
                placeholder={t(
                  "admin.config.stickers.uploadForm.packPlaceholder"
                )}
                disabled={uploadMutation.isPending}
                onChange={(event) => {
                  setUploadPack(event.target.value)
                  if (uploadErrors.pack) {
                    setUploadErrors((prev) => ({ ...prev, pack: undefined }))
                  }
                }}
              />
            </FormField>

            <FormField
              label={t("admin.config.stickers.uploadForm.nameLabel")}
              required
              hint={t("admin.config.stickers.uploadForm.nameHint")}
              error={uploadErrors.name}
            >
              <TextInput
                ref={uploadNameRef}
                value={uploadName}
                placeholder={t(
                  "admin.config.stickers.uploadForm.namePlaceholder"
                )}
                disabled={uploadMutation.isPending}
                onChange={(event) => {
                  setUploadName(event.target.value)
                  if (uploadErrors.name) {
                    setUploadErrors((prev) => ({ ...prev, name: undefined }))
                  }
                }}
              />
            </FormField>

            <FormField
              label={t("admin.config.stickers.uploadForm.fileLabel")}
              required
              hint={t("admin.config.stickers.uploadForm.fileHint")}
              error={uploadErrors.file}
            >
              <FileDrop
                accept="image/png,image/webp"
                acceptLabel="PNG, WebP"
                maxSize={STICKER_MAX_BYTES}
                value={uploadFile}
                disabled={uploadMutation.isPending}
                error={uploadErrors.file}
                onFileSelect={(file) => {
                  setUploadFile(file)
                  setUploadErrors((prev) => ({ ...prev, file: undefined }))
                }}
              />
            </FormField>

            {previewUrl ? (
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- Local blob preview URL before upload. */}
                <img
                  src={previewUrl}
                  alt={uploadName.trim() || uploadFile?.name || ""}
                  width={64}
                  height={64}
                  className="size-16 rounded-md border border-border bg-background object-contain"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("admin.config.stickers.uploadForm.previewLabel")}
                  </p>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {uploadName.trim() || uploadFile?.name}
                  </p>
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={uploadMutation.isPending}
                onClick={() => setUploadOpen(false)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={uploadMutation.isPending}
              >
                {t("admin.config.stickers.uploadForm.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("admin.config.stickers.editForm.title")}
            </DialogTitle>
            <DialogDescription>
              {t("admin.config.stickers.editForm.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} noValidate className="space-y-4">
            {editErrors.form ? (
              <InlineAlert variant="error" description={editErrors.form} />
            ) : null}

            <FormField
              label={t("admin.config.stickers.uploadForm.packLabel")}
              required
              error={editErrors.pack}
            >
              <TextInput
                ref={editPackRef}
                list={packListId}
                value={editPack}
                disabled={updateMutation.isPending}
                onChange={(event) => {
                  setEditPack(event.target.value)
                  if (editErrors.pack) {
                    setEditErrors((prev) => ({ ...prev, pack: undefined }))
                  }
                }}
              />
            </FormField>

            <FormField
              label={t("admin.config.stickers.uploadForm.nameLabel")}
              required
              error={editErrors.name}
            >
              <TextInput
                ref={editNameRef}
                value={editName}
                disabled={updateMutation.isPending}
                onChange={(event) => {
                  setEditName(event.target.value)
                  if (editErrors.name) {
                    setEditErrors((prev) => ({ ...prev, name: undefined }))
                  }
                }}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={updateMutation.isPending}
                onClick={() => setEditTarget(null)}
              >
                {t("common.actions.cancel")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={updateMutation.isPending}
              >
                {t("admin.config.stickers.editForm.submit")}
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
        title={t("admin.config.stickers.deleteDialog.title", {
          name: deleteTarget?.name ?? "",
        })}
        description={t("admin.config.stickers.deleteDialog.description")}
        confirmLabel={t("admin.config.stickers.deleteDialog.confirm")}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget)
          }
        }}
      />
    </div>
  )
}
