"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  EyeIcon,
  EyeOffIcon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react"

import { Banner } from "@/components/common/banner"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/error-state"
import { FormErrorSummary, FormField } from "@/components/common/form-field"
import { IconButton } from "@/components/common/icon-button"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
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
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import type { NovelStatus, StudioNovelDetail } from "@/lib/contracts/studio"
import {
  novelDraftInputSchema,
  novelUpdateInputSchema,
  type NovelDraftInput,
  type NovelUpdateInput,
} from "@/lib/schemas/studio"

import { CoverUploader } from "./cover-uploader"
import { NovelAppealAction } from "./novel-appeal-dialog"
import { NovelHiddenBadge, NovelStateBadge } from "./novel-state-badge"
import {
  createStudioNovel,
  deleteStudioNovel,
  formatStudioDateTime,
  getStudioNovelDetail,
  listCatalogGenres,
  setStudioNovelHidden,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  submitStudioNovel,
  updateStudioNovel,
  withdrawStudioNovel,
} from "./studio-novels-api"
import { NovelEditorSkeleton } from "./studio-novels-skeletons"

type SourceLang = "vi" | "en" | "zh"

interface FormValues {
  title: string
  titleOriginal: string
  altTitles: string[]
  authorName: string
  sourceLang: SourceLang
  originLang: SourceLang | null
  description: string
  genres: string[]
  isMature: boolean
  status: NovelStatus
  rightsConfirmed: boolean
}

type FormFieldName =
  | "title"
  | "titleOriginal"
  | "altTitles"
  | "authorName"
  | "sourceLang"
  | "originLang"
  | "description"
  | "genres"
  | "rightsConfirmed"
  | "cover"

type FormErrors = Partial<Record<FormFieldName, string>>

const FIELD_DOM_IDS: Record<FormFieldName, string> = {
  title: "novel-title",
  titleOriginal: "novel-title-original",
  altTitles: "novel-alt-title-input",
  authorName: "novel-author-name",
  sourceLang: "novel-source-lang",
  originLang: "novel-origin-lang",
  description: "novel-description",
  genres: "novel-genres-fieldset",
  rightsConfirmed: "novel-rights-confirmed",
  cover: "novel-cover-section",
}

const EMPTY_FORM: FormValues = {
  title: "",
  titleOriginal: "",
  altTitles: [],
  authorName: "",
  sourceLang: "vi",
  originLang: null,
  description: "",
  genres: [],
  isMature: false,
  status: "ongoing",
  rightsConfirmed: false,
}

function novelDetailToForm(novel: StudioNovelDetail): FormValues {
  return {
    title: novel.title,
    titleOriginal: novel.titleOriginal ?? "",
    altTitles: [...novel.altTitles],
    authorName: novel.authorName ?? "",
    sourceLang: novel.sourceLang,
    originLang: novel.sourceLang === "vi" ? novel.originLang : null,
    description: novel.description ?? "",
    genres: [...novel.genres],
    isMature: novel.isMature,
    status: novel.status,
    rightsConfirmed: Boolean(novel.rightsConfirmedAt),
  }
}

function getDraftStorageKey(mode: "create" | "edit", novelId: string | null) {
  return `nifi-studio-novel-draft:${mode === "create" ? "moi" : novelId ?? "moi"}`
}

interface StoredDraft {
  title: string
  titleOriginal: string
  altTitles: string[]
  authorName: string
  sourceLang: SourceLang
  originLang: SourceLang | null
  description: string
  genres: string[]
  isMature: boolean
  status: NovelStatus
}

const draftListeners = new Set<() => void>()

function emitDraftChange() {
  for (const listener of draftListeners) {
    listener()
  }
}

function subscribeDraftStorage(listener: () => void) {
  draftListeners.add(listener)
  const onStorage = () => listener()
  window.addEventListener("storage", onStorage)
  return () => {
    draftListeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

function readRawStoredDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return null
    const rec = parsed as Record<string, unknown>
    const sourceLang: SourceLang =
      rec.sourceLang === "en" || rec.sourceLang === "zh" || rec.sourceLang === "vi"
        ? rec.sourceLang
        : "vi"
    const originLang: SourceLang | null =
      sourceLang === "vi" &&
      (rec.originLang === "en" ||
        rec.originLang === "zh" ||
        rec.originLang === "vi")
        ? rec.originLang
        : null
    const status: NovelStatus =
      rec.status === "completed" ||
      rec.status === "hiatus" ||
      rec.status === "ongoing"
        ? rec.status
        : "ongoing"
    return {
      title: typeof rec.title === "string" ? rec.title : "",
      titleOriginal:
        typeof rec.titleOriginal === "string" ? rec.titleOriginal : "",
      altTitles: Array.isArray(rec.altTitles)
        ? rec.altTitles.filter((v): v is string => typeof v === "string").slice(0, 10)
        : [],
      authorName: typeof rec.authorName === "string" ? rec.authorName : "",
      sourceLang,
      originLang,
      description: typeof rec.description === "string" ? rec.description : "",
      genres: Array.isArray(rec.genres)
        ? rec.genres.filter((v): v is string => typeof v === "string").slice(0, 5)
        : [],
      isMature: Boolean(rec.isMature),
      status,
    }
  } catch {
    return null
  }
}

function writeStoredDraft(key: string, values: FormValues) {
  try {
    const payload: StoredDraft = {
      title: values.title,
      titleOriginal: values.titleOriginal,
      altTitles: values.altTitles,
      authorName: values.authorName,
      sourceLang: values.sourceLang,
      originLang: values.sourceLang === "vi" ? values.originLang : null,
      description: values.description,
      genres: values.genres,
      isMature: values.isMature,
      status: values.status,
    }
    window.localStorage.setItem(key, JSON.stringify(payload))
    emitDraftChange()
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

function removeStoredDraft(key: string) {
  try {
    window.localStorage.removeItem(key)
    emitDraftChange()
  } catch {
    // Ignore storage errors.
  }
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx])
}

function normalizeNullableText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function validateFormField(
  field: FormFieldName,
  values: FormValues,
  mode: "create" | "edit"
): string | undefined {
  switch (field) {
    case "title": {
      const len = [...values.title.trim()].length
      if (len < 1 || len > 200) {
        return t("studio.novels.editor.validation.titleRequired")
      }
      return undefined
    }
    case "titleOriginal": {
      const len = [...values.titleOriginal.trim()].length
      if (len > 300) {
        return t("studio.novels.editor.validation.titleOriginalTooLong")
      }
      return undefined
    }
    case "altTitles": {
      if (values.altTitles.length > 10) {
        return t("studio.novels.editor.validation.altTitlesMax")
      }
      for (const item of values.altTitles) {
        const len = [...item.trim()].length
        if (len < 1 || len > 300) {
          return t("studio.novels.editor.validation.altTitleInvalid")
        }
      }
      return undefined
    }
    case "authorName": {
      const len = [...values.authorName.trim()].length
      if (len > 200) {
        return t("studio.novels.editor.validation.authorNameTooLong")
      }
      return undefined
    }
    case "originLang": {
      if (values.sourceLang !== "vi" && values.originLang !== null) {
        return t("studio.novels.editor.validation.originLangInvalid")
      }
      return undefined
    }
    case "description": {
      const len = [...values.description.trim()].length
      if (len > 5000) {
        return t("studio.novels.editor.validation.descriptionTooLong")
      }
      return undefined
    }
    case "genres": {
      if (values.genres.length < 1) {
        return t("studio.novels.editor.validation.genresMin")
      }
      if (values.genres.length > 5) {
        return t("studio.novels.editor.validation.genresMax")
      }
      return undefined
    }
    case "rightsConfirmed": {
      if (mode === "create" && !values.rightsConfirmed) {
        return t("studio.novels.editor.validation.rightsRequired")
      }
      return undefined
    }
    default:
      return undefined
  }
}

function validateAllFields(
  values: FormValues,
  mode: "create" | "edit"
): FormErrors {
  const fieldsToCheck: FormFieldName[] = [
    "title",
    "titleOriginal",
    "altTitles",
    "authorName",
    "originLang",
    "description",
    "genres",
    ...(mode === "create" ? (["rightsConfirmed"] as const) : []),
  ]
  const errors: FormErrors = {}
  for (const field of fieldsToCheck) {
    const err = validateFormField(field, values, mode)
    if (err) {
      errors[field] = err
    }
  }
  return errors
}

function buildCreatePayload(values: FormValues): NovelDraftInput {
  return {
    title: values.title.trim(),
    titleOriginal: normalizeNullableText(values.titleOriginal),
    altTitles: values.altTitles.map((item) => item.trim()).filter(Boolean),
    authorName: normalizeNullableText(values.authorName),
    sourceLang: values.sourceLang,
    originLang: values.sourceLang === "vi" ? values.originLang : null,
    description: normalizeNullableText(values.description),
    genres: values.genres,
    isMature: values.isMature,
    status: values.status,
    rightsConfirmed: true,
  }
}

function buildUpdatePayload(
  values: FormValues,
  base: FormValues
): NovelUpdateInput {
  const patch: NovelUpdateInput = {}

  const nextTitle = values.title.trim()
  if (nextTitle !== base.title.trim()) {
    patch.title = nextTitle
  }

  const nextOriginal = normalizeNullableText(values.titleOriginal)
  if (nextOriginal !== normalizeNullableText(base.titleOriginal)) {
    patch.titleOriginal = nextOriginal
  }

  const nextAltTitles = values.altTitles
    .map((item) => item.trim())
    .filter(Boolean)
  if (!sameStringArray(nextAltTitles, base.altTitles)) {
    patch.altTitles = nextAltTitles
  }

  const nextAuthor = normalizeNullableText(values.authorName)
  if (nextAuthor !== normalizeNullableText(base.authorName)) {
    patch.authorName = nextAuthor
  }

  const nextOriginLang = values.sourceLang === "vi" ? values.originLang : null
  const baseOriginLang = base.sourceLang === "vi" ? base.originLang : null

  if (values.sourceLang !== base.sourceLang) {
    patch.sourceLang = values.sourceLang
    if (values.sourceLang !== "vi") {
      patch.originLang = null
    } else if (nextOriginLang !== baseOriginLang) {
      patch.originLang = nextOriginLang
    }
  } else if (nextOriginLang !== baseOriginLang) {
    patch.originLang = nextOriginLang
  }

  const nextDescription = normalizeNullableText(values.description)
  if (nextDescription !== normalizeNullableText(base.description)) {
    patch.description = nextDescription
  }

  if (!sameStringArray(values.genres, base.genres)) {
    patch.genres = values.genres
  }

  if (values.isMature !== base.isMature) {
    patch.isMature = values.isMature
  }

  if (values.status !== base.status) {
    patch.status = values.status
  }

  return patch
}

function inferSubmitFieldErrors(err: StudioNovelsApiError): FormErrors {
  const mapped: FormErrors = {}
  for (const [key, msg] of Object.entries(err.fieldErrors)) {
    const normalized = key.toLowerCase()
    if (normalized.includes("description")) {
      mapped.description = msg
    } else if (normalized.includes("cover")) {
      mapped.cover = msg
    } else if (normalized.includes("title")) {
      mapped.title = msg
    } else if (normalized.includes("genre")) {
      mapped.genres = msg
    }
  }

  const detail = (err.problem.detail ?? err.message).toLowerCase()
  if (
    !mapped.description &&
    (detail.includes("mô tả") || detail.includes("description"))
  ) {
    mapped.description = err.message
  }
  if (!mapped.cover && (detail.includes("bìa") || detail.includes("cover"))) {
    mapped.cover = err.message
  }

  return mapped
}

export interface NovelEditorWorkspaceProps {
  mode: "create" | "edit"
  novelId: string | null
  /**
   * Chừa chỗ cho P5-10 gắn ModerationNotice ("Vì sao không hiển thị?").
   */
  moderationNoticeSlot?: React.ReactNode
}

export function NovelEditorWorkspace({
  mode,
  novelId,
  moderationNoticeSlot,
}: NovelEditorWorkspaceProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const draftKey = React.useMemo(
    () => getDraftStorageKey(mode, novelId),
    [mode, novelId]
  )

  const [localEdits, setLocalEdits] = React.useState<{
    baseKey: string
    values: FormValues
  } | null>(null)
  const [altTitleDraft, setAltTitleDraft] = React.useState("")
  const [altTitleInputError, setAltTitleInputError] = React.useState<
    string | undefined
  >(undefined)
  const [touched, setTouched] = React.useState<
    Partial<Record<FormFieldName, boolean>>
  >({})
  const [errors, setErrors] = React.useState<FormErrors>({})
  const [serverBannerError, setServerBannerError] = React.useState<{
    title: string
    message: string
  } | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)

  const detailQuery = useQuery({
    queryKey: studioNovelsQueryKeys.detail(novelId ?? "moi"),
    queryFn: () => getStudioNovelDetail(novelId!),
    enabled: mode === "edit" && Boolean(novelId),
    retry: (failureCount, error) =>
      !(
        error instanceof StudioNovelsApiError &&
        error.status >= 400 &&
        error.status < 500
      ) && failureCount < 2,
  })

  const genresQuery = useQuery({
    queryKey: studioNovelsQueryKeys.genres,
    queryFn: listCatalogGenres,
  })

  const novel = mode === "edit" ? detailQuery.data ?? null : null
  const isReadOnly = novel?.state === "pending"
  const isPublic = novel?.state === "approved"

  const baseKey =
    mode === "create"
      ? "create"
      : novel
        ? `${novel.id}:${novel.updatedAt}`
        : "loading"

  const serverBase = React.useMemo(
    () => (mode === "edit" && novel ? novelDetailToForm(novel) : EMPTY_FORM),
    [mode, novel]
  )

  const rawStoredDraft = React.useSyncExternalStore(
    subscribeDraftStorage,
    () => readRawStoredDraft(draftKey),
    () => null
  )
  const parsedStoredDraft = React.useMemo(
    () => parseStoredDraft(rawStoredDraft),
    [rawStoredDraft]
  )

  const hasStoredDraft =
    !isReadOnly &&
    parsedStoredDraft !== null &&
    (mode === "edit" ||
      Boolean(
        parsedStoredDraft.title ||
          parsedStoredDraft.description ||
          parsedStoredDraft.genres.length > 0
      ))

  const activeLocalValues =
    localEdits && localEdits.baseKey === baseKey ? localEdits.values : null

  const values: FormValues = React.useMemo(() => {
    if (activeLocalValues) {
      return activeLocalValues
    }
    if (hasStoredDraft && parsedStoredDraft) {
      return {
        ...serverBase,
        ...parsedStoredDraft,
        rightsConfirmed:
          mode === "create" ? false : serverBase.rightsConfirmed,
      }
    }
    return serverBase
  }, [activeLocalValues, hasStoredDraft, mode, parsedStoredDraft, serverBase])

  const draftRestored = hasStoredDraft && activeLocalValues === null

  // Autosave form draft into localStorage after 1s idle (never saves cover or read-only pending state)
  React.useEffect(() => {
    if (baseKey === "loading" || isReadOnly || !activeLocalValues) return

    const hasAnyDiff =
      activeLocalValues.title !== serverBase.title ||
      activeLocalValues.titleOriginal !== serverBase.titleOriginal ||
      !sameStringArray(activeLocalValues.altTitles, serverBase.altTitles) ||
      activeLocalValues.authorName !== serverBase.authorName ||
      activeLocalValues.sourceLang !== serverBase.sourceLang ||
      activeLocalValues.originLang !== serverBase.originLang ||
      activeLocalValues.description !== serverBase.description ||
      !sameStringArray(activeLocalValues.genres, serverBase.genres) ||
      activeLocalValues.isMature !== serverBase.isMature ||
      activeLocalValues.status !== serverBase.status

    const timer = window.setTimeout(() => {
      if (hasAnyDiff) {
        writeStoredDraft(draftKey, activeLocalValues)
      } else {
        removeStoredDraft(draftKey)
      }
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [activeLocalValues, baseKey, draftKey, isReadOnly, serverBase])

  const focusFirstError = React.useCallback((nextErrors: FormErrors) => {
    const order: FormFieldName[] = [
      "title",
      "titleOriginal",
      "altTitles",
      "authorName",
      "sourceLang",
      "originLang",
      "description",
      "genres",
      "rightsConfirmed",
      "cover",
    ]
    for (const field of order) {
      if (nextErrors[field]) {
        const el = document.getElementById(FIELD_DOM_IDS[field])
        if (el instanceof HTMLElement) {
          el.focus()
          el.scrollIntoView({ behavior: "smooth", block: "center" })
        }
        break
      }
    }
  }, [])

  const updateField = <K extends keyof FormValues>(
    field: K,
    nextValue: FormValues[K]
  ) => {
    const updated: FormValues = { ...values, [field]: nextValue }
    if (field === "sourceLang" && nextValue !== "vi") {
      updated.originLang = null
    }
    setLocalEdits({ baseKey, values: updated })

    if (touched[field as FormFieldName] || errors[field as FormFieldName]) {
      const err = validateFormField(field as FormFieldName, updated, mode)
      setErrors((prevErrors) => {
        const next = { ...prevErrors }
        if (err) {
          next[field as FormFieldName] = err
        } else {
          delete next[field as FormFieldName]
        }
        if (field === "sourceLang" && nextValue !== "vi") {
          delete next.originLang
        }
        return next
      })
    }
  }

  const handleFieldBlur = (field: FormFieldName) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
    const err = validateFormField(field, values, mode)
    setErrors((prev) => {
      const next = { ...prev }
      if (err) {
        next[field] = err
      } else {
        delete next[field]
      }
      return next
    })
  }

  const handleAddAltTitle = () => {
    const trimmed = altTitleDraft.trim()
    const length = [...trimmed].length
    if (length < 1 || length > 300) {
      setAltTitleInputError(t("studio.novels.editor.validation.altTitleInvalid"))
      return
    }
    if (values.altTitles.length >= 10) {
      setAltTitleInputError(t("studio.novels.editor.validation.altTitlesMax"))
      return
    }
    if (
      values.altTitles.some(
        (existing) => existing.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setAltTitleInputError(
        t("studio.novels.editor.validation.altTitleDuplicate")
      )
      return
    }
    setAltTitleInputError(undefined)
    setAltTitleDraft("")
    updateField("altTitles", [...values.altTitles, trimmed])
  }

  const handleRemoveAltTitle = (index: number) => {
    const next = values.altTitles.filter((_, idx) => idx !== index)
    updateField("altTitles", next)
  }

  const toggleGenre = (slug: string, checked: boolean) => {
    const exists = values.genres.includes(slug)
    if (checked && !exists) {
      if (values.genres.length >= 5) {
        setErrors((prev) => ({
          ...prev,
          genres: t("studio.novels.editor.validation.genresMax"),
        }))
        return
      }
      updateField("genres", [...values.genres, slug])
      setTouched((prev) => ({ ...prev, genres: true }))
    } else if (!checked && exists) {
      updateField(
        "genres",
        values.genres.filter((item) => item !== slug)
      )
      setTouched((prev) => ({ ...prev, genres: true }))
    }
  }

  const createMutation = useMutation({
    mutationFn: (payload: NovelDraftInput) => createStudioNovel(payload),
    onSuccess: async (created, variables) => {
      removeStoredDraft(draftKey)
      setLocalEdits(null)
      setServerBannerError(null)
      notify.success(
        t("studio.novels.editor.createSuccess", { title: variables.title })
      )
      await queryClient.invalidateQueries({
        queryKey: studioNovelsQueryKeys.all,
      })
      router.push(`/studio/truyen/${encodeURIComponent(created.id)}`)
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        setServerBannerError({
          title:
            err.status === 409
              ? t("studio.novels.editor.conflictAlertTitle")
              : t("common.states.errorTitle"),
          message: err.message,
        })
        if (Object.keys(err.fieldErrors).length > 0) {
          setErrors((prev) => ({
            ...prev,
            ...(err.fieldErrors as FormErrors),
          }))
        }
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const updateMutation = useMutation({
    mutationFn: (payload: NovelUpdateInput) =>
      updateStudioNovel(novelId!, payload),
    onSuccess: async (result) => {
      removeStoredDraft(draftKey)
      setLocalEdits(null)
      setServerBannerError(null)
      notify.success(
        result.applied === "revision"
          ? t("studio.novels.editor.saveRevisionSuccess", {
              title: values.title.trim(),
            })
          : t("studio.novels.editor.saveDirectSuccess", {
              title: values.title.trim(),
            })
      )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId!),
        }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.all,
        }),
      ])
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        setServerBannerError({
          title:
            err.status === 409
              ? t("studio.novels.editor.conflictAlertTitle")
              : t("common.states.errorTitle"),
          message: err.message,
        })
        if (Object.keys(err.fieldErrors).length > 0) {
          setErrors((prev) => ({
            ...prev,
            ...(err.fieldErrors as FormErrors),
          }))
        }
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const submitReviewMutation = useMutation({
    mutationFn: () => submitStudioNovel(novelId!),
    onSuccess: async () => {
      setServerBannerError(null)
      notify.success(
        t("studio.novels.actions.submitSuccess", {
          title: novel?.title ?? values.title,
        })
      )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId!),
        }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.all,
        }),
      ])
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        if (err.status === 400) {
          const inferred = inferSubmitFieldErrors(err)
          if (Object.keys(inferred).length > 0) {
            setErrors((prev) => ({ ...prev, ...inferred }))
            focusFirstError(inferred)
          }
          setServerBannerError({
            title: t("studio.novels.editor.submitMissingFieldsTitle"),
            message:
              err.problem.detail ||
              t("studio.novels.editor.submitMissingFieldsDesc"),
          })
        } else {
          setServerBannerError({
            title:
              err.status === 409
                ? t("studio.novels.editor.conflictAlertTitle")
                : t("common.states.errorTitle"),
            message: err.message,
          })
        }
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const withdrawMutation = useMutation({
    mutationFn: () => withdrawStudioNovel(novelId!),
    onSuccess: async (result) => {
      setServerBannerError(null)
      notify.success(
        result.withdrawn === "revision"
          ? t("studio.novels.actions.withdrawRevisionSuccess", {
              title: novel?.title ?? values.title,
            })
          : t("studio.novels.actions.withdrawSubmissionSuccess", {
              title: novel?.title ?? values.title,
            })
      )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId!),
        }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.all,
        }),
      ])
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        setServerBannerError({
          title: t("studio.novels.editor.conflictAlertTitle"),
          message: err.message,
        })
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const hiddenMutation = useMutation({
    mutationFn: () => setStudioNovelHidden(novelId!, !novel?.isHidden),
    onSuccess: async () => {
      notify.success(
        novel?.isHidden
          ? t("studio.novels.actions.unhideSuccess", {
              title: novel.title,
            })
          : t("studio.novels.actions.hideSuccess", {
              title: novel?.title ?? values.title,
            })
      )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId!),
        }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.all,
        }),
      ])
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteStudioNovel(novelId!),
    onSuccess: async () => {
      removeStoredDraft(draftKey)
      setDeleteDialogOpen(false)
      notify.success(
        t("studio.novels.deleteConfirm.successToast", {
          title: novel?.title ?? values.title,
        })
      )
      await queryClient.invalidateQueries({
        queryKey: studioNovelsQueryKeys.all,
      })
      router.push("/studio")
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isReadOnly) return

    setServerBannerError(null)
    const nextErrors = validateAllFields(values, mode)
    setErrors(nextErrors)
    setTouched({
      title: true,
      titleOriginal: true,
      altTitles: true,
      authorName: true,
      originLang: true,
      description: true,
      genres: true,
      rightsConfirmed: mode === "create",
    })

    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors)
      return
    }

    if (mode === "create") {
      const candidate = buildCreatePayload(values)
      const parsed = novelDraftInputSchema.safeParse(candidate)
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0]
        setServerBannerError({
          title: t("common.states.errorTitle"),
          message: firstIssue?.message ?? t("errors.VALIDATION_FAILED"),
        })
        return
      }
      createMutation.mutate(parsed.data)
      return
    }

    const patch = buildUpdatePayload(values, serverBase)
    if (Object.keys(patch).length === 0) {
      notify.info(t("studio.novels.editor.validation.noChanges"))
      return
    }
    const parsedPatch = novelUpdateInputSchema.safeParse(patch)
    if (!parsedPatch.success) {
      const firstIssue = parsedPatch.error.issues[0]
      setServerBannerError({
        title: t("common.states.errorTitle"),
        message: firstIssue?.message ?? t("errors.VALIDATION_FAILED"),
      })
      return
    }
    updateMutation.mutate(parsedPatch.data)
  }

  // Edit mode loading / error states (404 → not found, 403 → StudioForbiddenState)
  if (mode === "edit") {
    if (detailQuery.isPending) {
      return (
        <LoadingState
          isLoading
          label={t("studio.novels.editor.loading")}
          skeleton={<NovelEditorSkeleton />}
        />
      )
    }

    if (detailQuery.isError) {
      const err = detailQuery.error
      if (err instanceof StudioNovelsApiError && err.status === 403) {
        return <StudioForbiddenState />
      }
      if (err instanceof StudioNovelsApiError && err.status === 404) {
        return (
          <div className="space-y-4">
            <ErrorState
              code="FORBIDDEN"
              title={t("studio.novels.editor.notFoundTitle")}
              message={t("studio.novels.editor.notFoundDesc")}
            />
            <div className="flex justify-center">
              <Button asChild variant="outline" size="sm">
                <Link href="/studio">
                  <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("studio.novels.editor.backToList")}</span>
                </Link>
              </Button>
            </div>
          </div>
        )
      }
      return (
        <ErrorState
          code={
            err instanceof StudioNovelsApiError ? err.problem.code : "INTERNAL"
          }
          title={t("common.states.errorTitle")}
          message={err instanceof StudioNovelsApiError ? err.message : undefined}
          requestId={
            err instanceof StudioNovelsApiError
              ? err.problem.requestId
              : undefined
          }
          onRetry={() => {
            void detailQuery.refetch()
          }}
        />
      )
    }
  }

  const errorSummaryList = (
    Object.entries(errors) as Array<[FormFieldName, string | undefined]>
  )
    .filter((entry): entry is [FormFieldName, string] => Boolean(entry[1]))
    .map(([field, message]) => ({
      id: FIELD_DOM_IDS[field],
      message,
    }))

  const isSaving = createMutation.isPending || updateMutation.isPending
  const isActionBusy =
    isSaving ||
    submitReviewMutation.isPending ||
    withdrawMutation.isPending ||
    hiddenMutation.isPending ||
    deleteMutation.isPending

  const canSubmitForReview =
    novel !== null && (novel.state === "draft" || novel.state === "rejected")
  const canToggleHidden = novel !== null && novel.state === "approved"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/studio">
                <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
                <span>{t("studio.novels.editor.backToList")}</span>
              </Link>
            </Button>
          </div>

          <h1 className="break-words text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {mode === "create"
              ? t("studio.novels.editor.createHeading")
              : novel?.title ?? t("studio.novels.editor.editHeading")}
          </h1>

          {mode === "create" ? (
            <p className="text-sm text-muted-foreground">
              {t("studio.novels.editor.createSubtitle")}
            </p>
          ) : novel ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <NovelStateBadge state={novel.state} />
              {novel.isHidden ? <NovelHiddenBadge /> : null}
              {novel.pendingRevision ? (
                <Badge
                  variant="outline"
                  className="h-6 border-info-border bg-info-bg px-2.5 text-xs font-medium text-info-text"
                >
                  {t("studio.novels.states.pendingRevision")}
                </Badge>
              ) : null}
              {novel.isMature ? (
                <Badge variant="destructive" className="h-6 px-2 text-xs">
                  {t("studio.novels.states.mature")}
                </Badge>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Slot gắn ModerationNotice ("Vì sao không hiển thị?") */}
      {(() => {
        const shouldShowNotice =
          mode === "edit" &&
          novel !== null &&
          (novel.state !== "approved" ||
            novel.isHidden ||
            novel.pendingRevision !== null ||
            novel.chapterCounts.published === 0)
        const resolvedNotice =
          moderationNoticeSlot ??
          (shouldShowNotice ? (
            <ModerationNotice
              targetType="novel"
              targetId={novel.id}
              hideEditAction
            />
          ) : null)
        return resolvedNotice ? (
          <div data-slot="novel-editor-moderation-notice">{resolvedNotice}</div>
        ) : null
      })()}

      {isPublic ? (
        <Banner
          variant="warning"
          title={t("studio.novels.editor.approvedBannerTitle")}
          message={t("studio.novels.editor.approvedBannerMessage")}
          className="rounded-lg border"
        />
      ) : null}

      {isReadOnly ? (
        <InlineAlert
          variant="warning"
          title={t("studio.novels.editor.pendingAlertTitle")}
          description={t("studio.novels.editor.pendingAlertDesc")}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={withdrawMutation.isPending}
              onClick={() => withdrawMutation.mutate()}
            >
              {withdrawMutation.isPending ? (
                <Spinner size="sm" />
              ) : (
                <Undo2Icon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("studio.novels.card.withdrawButton")}</span>
            </Button>
          }
        />
      ) : null}

      {novel?.pendingRevision ? (
        <InlineAlert
          variant="info"
          title={t("studio.novels.editor.pendingRevisionAlertTitle")}
          description={t("studio.novels.editor.pendingRevisionAlertDesc", {
            date: formatStudioDateTime(novel.pendingRevision.createdAt),
          })}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={withdrawMutation.isPending}
              onClick={() => withdrawMutation.mutate()}
            >
              {withdrawMutation.isPending ? (
                <Spinner size="sm" />
              ) : (
                <Undo2Icon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("studio.novels.card.withdrawRevisionButton")}</span>
            </Button>
          }
        />
      ) : null}

      {novel?.state === "rejected" && novel.lastDecision ? (
        <InlineAlert
          variant="error"
          title={t("studio.novels.editor.rejectedAlertTitle")}
          description={
            <p className="whitespace-pre-wrap break-words">
              {novel.lastDecision.reason?.trim() ||
                t("studio.novels.card.defaultRejectionReason")}
            </p>
          }
          action={
            <NovelAppealAction
              novelId={novel.id}
              novelTitle={novel.title}
              queueId={novel.lastDecision.queueId}
              canAppeal={novel.lastDecision.canAppeal}
            />
          }
        />
      ) : null}

      {draftRestored && !isReadOnly ? (
        <InlineAlert
          variant="info"
          description={t("studio.novels.editor.draftRestoredNotice")}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                removeStoredDraft(draftKey)
                setLocalEdits(null)
                setErrors({})
              }}
            >
              {t("studio.novels.editor.discardDraftButton")}
            </Button>
          }
        />
      ) : null}

      {serverBannerError ? (
        <InlineAlert
          variant="error"
          title={serverBannerError.title}
          description={serverBannerError.message}
        />
      ) : null}

      <FormErrorSummary errors={errorSummaryList} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <form onSubmit={handleFormSubmit} className="space-y-6" noValidate>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("studio.novels.editor.sections.basic")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <FormField
                label={t("studio.novels.editor.fields.titleLabel")}
                htmlFor={FIELD_DOM_IDS.title}
                required
                hint={t("studio.novels.editor.fields.titleHint")}
                error={errors.title}
                counter={{ current: [...values.title.trim()].length, max: 200 }}
              >
                <TextInput
                  id={FIELD_DOM_IDS.title}
                  value={values.title}
                  maxLength={220}
                  autoComplete="off"
                  disabled={isReadOnly}
                  placeholder={t("studio.novels.editor.fields.titlePlaceholder")}
                  onChange={(event) => updateField("title", event.target.value)}
                  onBlur={() => handleFieldBlur("title")}
                />
              </FormField>

              <FormField
                label={t("studio.novels.editor.fields.titleOriginalLabel")}
                htmlFor={FIELD_DOM_IDS.titleOriginal}
                requirementHint="optional"
                hint={t("studio.novels.editor.fields.titleOriginalHint")}
                error={errors.titleOriginal}
                counter={{
                  current: [...values.titleOriginal.trim()].length,
                  max: 300,
                }}
              >
                <TextInput
                  id={FIELD_DOM_IDS.titleOriginal}
                  value={values.titleOriginal}
                  maxLength={320}
                  autoComplete="off"
                  disabled={isReadOnly}
                  placeholder={t(
                    "studio.novels.editor.fields.titleOriginalPlaceholder"
                  )}
                  onChange={(event) =>
                    updateField("titleOriginal", event.target.value)
                  }
                  onBlur={() => handleFieldBlur("titleOriginal")}
                />
              </FormField>

              <div className="space-y-2">
                <FormField
                  label={t("studio.novels.editor.fields.altTitlesLabel")}
                  htmlFor={FIELD_DOM_IDS.altTitles}
                  requirementHint="optional"
                  hint={t("studio.novels.editor.fields.altTitlesHint")}
                  error={altTitleInputError ?? errors.altTitles}
                >
                  <div className="flex gap-2">
                    <TextInput
                      id={FIELD_DOM_IDS.altTitles}
                      value={altTitleDraft}
                      maxLength={300}
                      autoComplete="off"
                      disabled={isReadOnly || values.altTitles.length >= 10}
                      placeholder={t(
                        "studio.novels.editor.fields.altTitlesPlaceholder"
                      )}
                      onChange={(event) => {
                        setAltTitleDraft(event.target.value)
                        if (altTitleInputError) setAltTitleInputError(undefined)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          handleAddAltTitle()
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isReadOnly || values.altTitles.length >= 10}
                      onClick={handleAddAltTitle}
                      className="shrink-0"
                    >
                      <PlusIcon aria-hidden="true" className="size-4" />
                      <span>{t("studio.novels.editor.fields.altTitlesAdd")}</span>
                    </Button>
                  </div>
                </FormField>

                {values.altTitles.length > 0 ? (
                  <ul className="flex flex-wrap gap-2 pt-1">
                    {values.altTitles.map((name, index) => (
                      <li
                        key={`${name}-${index}`}
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted/60 py-1 pr-1 pl-2.5 text-xs text-foreground"
                      >
                        <span className="truncate">{name}</span>
                        {!isReadOnly ? (
                          <IconButton
                            icon={<XIcon className="size-3.5" />}
                            label={t(
                              "studio.novels.editor.fields.altTitlesRemove",
                              { name }
                            )}
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => handleRemoveAltTitle(index)}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("studio.novels.editor.fields.altTitlesEmpty")}
                  </p>
                )}
              </div>

              <FormField
                label={t("studio.novels.editor.fields.authorNameLabel")}
                htmlFor={FIELD_DOM_IDS.authorName}
                requirementHint="optional"
                hint={t("studio.novels.editor.fields.authorNameHint")}
                error={errors.authorName}
                counter={{
                  current: [...values.authorName.trim()].length,
                  max: 200,
                }}
              >
                <TextInput
                  id={FIELD_DOM_IDS.authorName}
                  value={values.authorName}
                  maxLength={220}
                  autoComplete="off"
                  disabled={isReadOnly}
                  placeholder={t(
                    "studio.novels.editor.fields.authorNamePlaceholder"
                  )}
                  onChange={(event) =>
                    updateField("authorName", event.target.value)
                  }
                  onBlur={() => handleFieldBlur("authorName")}
                />
              </FormField>

              <FormField
                label={t("studio.novels.editor.fields.descriptionLabel")}
                htmlFor={FIELD_DOM_IDS.description}
                requirementHint="optional"
                hint={t("studio.novels.editor.fields.descriptionHint")}
                error={errors.description}
                counter={{
                  current: [...values.description.trim()].length,
                  max: 5000,
                }}
              >
                <Textarea
                  id={FIELD_DOM_IDS.description}
                  rows={6}
                  maxLength={5200}
                  disabled={isReadOnly}
                  value={values.description}
                  placeholder={t(
                    "studio.novels.editor.fields.descriptionPlaceholder"
                  )}
                  onChange={(event) =>
                    updateField("description", event.target.value)
                  }
                  onBlur={() => handleFieldBlur("description")}
                />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("studio.novels.editor.sections.classification")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label={t("studio.novels.editor.fields.sourceLangLabel")}
                  htmlFor={FIELD_DOM_IDS.sourceLang}
                  required
                  hint={t("studio.novels.editor.fields.sourceLangHint")}
                >
                  <Select
                    value={values.sourceLang}
                    disabled={isReadOnly}
                    onValueChange={(val) =>
                      updateField("sourceLang", val as SourceLang)
                    }
                  >
                    <SelectTrigger id={FIELD_DOM_IDS.sourceLang} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="vi">
                        {t("studio.novels.languages.vi")}
                      </SelectItem>
                      <SelectItem value="en">
                        {t("studio.novels.languages.en")}
                      </SelectItem>
                      <SelectItem value="zh">
                        {t("studio.novels.languages.zh")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                {values.sourceLang === "vi" ? (
                  <FormField
                    label={t("studio.novels.editor.fields.originLangLabel")}
                    htmlFor={FIELD_DOM_IDS.originLang}
                    requirementHint="optional"
                    hint={t("studio.novels.editor.fields.originLangHint")}
                    error={errors.originLang}
                  >
                    <Select
                      value={values.originLang ?? "none"}
                      disabled={isReadOnly}
                      onValueChange={(val) =>
                        updateField(
                          "originLang",
                          val === "none" ? null : (val as SourceLang)
                        )
                      }
                    >
                      <SelectTrigger
                        id={FIELD_DOM_IDS.originLang}
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">
                          {t("studio.novels.languages.none")}
                        </SelectItem>
                        <SelectItem value="en">
                          {t("studio.novels.languages.en")}
                        </SelectItem>
                        <SelectItem value="zh">
                          {t("studio.novels.languages.zh")}
                        </SelectItem>
                        <SelectItem value="vi">
                          {t("studio.novels.languages.vi")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                ) : null}
              </div>

              <fieldset
                id={FIELD_DOM_IDS.genres}
                tabIndex={-1}
                className="space-y-2.5"
              >
                <legend className="text-sm font-medium text-foreground">
                  <span>{t("studio.novels.editor.fields.genresLabel")}</span>
                  <span className="ml-1 font-normal text-muted-foreground">
                    {t("common.form.requiredMark")}
                  </span>
                </legend>
                <p className="text-xs text-muted-foreground">
                  {t("studio.novels.editor.fields.genresHint", {
                    count: formatNumber(values.genres.length),
                  })}
                </p>

                {genresQuery.isPending ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </div>
                ) : genresQuery.isError ? (
                  <ErrorState
                    code="INTERNAL"
                    title={t("studio.novels.editor.fields.genresError")}
                    onRetry={() => {
                      void genresQuery.refetch()
                    }}
                    className="py-4"
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {genresQuery.data.map((genre) => {
                      const isChecked = values.genres.includes(genre.slug)
                      const limitReached =
                        !isChecked && values.genres.length >= 5
                      const checkboxId = `genre-${genre.slug}`
                      return (
                        <label
                          key={genre.slug}
                          htmlFor={checkboxId}
                          className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm transition-colors hover:bg-muted/60 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={isChecked}
                            disabled={isReadOnly || limitReached}
                            onCheckedChange={(checked) =>
                              toggleGenre(genre.slug, checked === true)
                            }
                          />
                          <span className="truncate">{genre.name}</span>
                        </label>
                      )
                    })}
                  </div>
                )}

                {errors.genres ? (
                  <p
                    role="alert"
                    className="text-xs font-medium text-destructive-text"
                  >
                    {errors.genres}
                  </p>
                ) : null}
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label={t("studio.novels.editor.fields.statusLabel")}
                  htmlFor="novel-progress-status"
                  required
                >
                  <Select
                    value={values.status}
                    disabled={isReadOnly}
                    onValueChange={(val) =>
                      updateField("status", val as NovelStatus)
                    }
                  >
                    <SelectTrigger id="novel-progress-status" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ongoing">
                        {t("studio.novels.progressStatus.ongoing")}
                      </SelectItem>
                      <SelectItem value="completed">
                        {t("studio.novels.progressStatus.completed")}
                      </SelectItem>
                      <SelectItem value="hiatus">
                        {t("studio.novels.progressStatus.hiatus")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="novel-is-mature"
                      className="text-sm font-medium text-foreground"
                    >
                      {t("studio.novels.editor.fields.isMatureLabel")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("studio.novels.editor.fields.isMatureHint")}
                    </p>
                  </div>
                  <Switch
                    id="novel-is-mature"
                    checked={values.isMature}
                    disabled={isReadOnly}
                    onCheckedChange={(checked) =>
                      updateField("isMature", checked)
                    }
                  />
                </div>
              </div>

              {mode === "create" ? (
                <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      id={FIELD_DOM_IDS.rightsConfirmed}
                      checked={values.rightsConfirmed}
                      onCheckedChange={(checked) => {
                        updateField("rightsConfirmed", checked === true)
                        setTouched((prev) => ({
                          ...prev,
                          rightsConfirmed: true,
                        }))
                      }}
                      aria-invalid={Boolean(errors.rightsConfirmed)}
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor={FIELD_DOM_IDS.rightsConfirmed}
                      className="cursor-pointer text-sm leading-relaxed font-normal text-foreground"
                    >
                      {t("studio.novels.editor.fields.rightsLabel")}{" "}
                      <span className="text-muted-foreground">
                        {t("common.form.requiredMark")}
                      </span>
                    </Label>
                  </div>
                  {errors.rightsConfirmed ? (
                    <p
                      role="alert"
                      className="text-xs font-medium text-destructive-text"
                    >
                      {errors.rightsConfirmed}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {!isReadOnly ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="submit"
                disabled={isActionBusy}
                className="min-w-40"
              >
                {isSaving ? (
                  <>
                    <Spinner size="sm" />
                    <span>{t("common.actions.loading")}</span>
                  </>
                ) : (
                  <>
                    <SaveIcon aria-hidden="true" className="size-4" />
                    <span>
                      {mode === "create"
                        ? t("studio.novels.editor.submitCreate")
                        : isPublic
                          ? t("studio.novels.editor.submitSaveRevision")
                          : t("studio.novels.editor.submitSave")}
                    </span>
                  </>
                )}
              </Button>
            </div>
          ) : null}
        </form>

        <div className="space-y-6">
          <CoverUploader
            novelId={mode === "edit" ? novelId : null}
            novelTitle={values.title}
            currentPreviewUrl={
              novel ? novel.coverPreviewUrl ?? novel.coverUrl : null
            }
            isPublicNovel={isPublic}
            disabled={isReadOnly}
            externalError={errors.cover}
            onUploaded={() => {
              setErrors((prev) => {
                const next = { ...prev }
                delete next.cover
                return next
              })
            }}
          />

          {mode === "edit" && novel ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("studio.novels.editor.sections.actions")}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2.5">
                {canSubmitForReview ? (
                  <Button
                    type="button"
                    disabled={isActionBusy}
                    onClick={() => submitReviewMutation.mutate()}
                    className="w-full justify-start"
                  >
                    {submitReviewMutation.isPending ? (
                      <Spinner size="sm" />
                    ) : (
                      <SendIcon aria-hidden="true" className="size-4" />
                    )}
                    <span>{t("studio.novels.card.submitButton")}</span>
                  </Button>
                ) : null}

                {novel.state === "pending" || novel.pendingRevision ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isActionBusy}
                    onClick={() => withdrawMutation.mutate()}
                    className="w-full justify-start"
                  >
                    {withdrawMutation.isPending ? (
                      <Spinner size="sm" />
                    ) : (
                      <Undo2Icon aria-hidden="true" className="size-4" />
                    )}
                    <span>
                      {novel.state === "pending"
                        ? t("studio.novels.card.withdrawButton")
                        : t("studio.novels.card.withdrawRevisionButton")}
                    </span>
                  </Button>
                ) : null}

                {canToggleHidden ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isActionBusy}
                    onClick={() => hiddenMutation.mutate()}
                    className="w-full justify-start"
                  >
                    {hiddenMutation.isPending ? (
                      <Spinner size="sm" />
                    ) : novel.isHidden ? (
                      <EyeIcon aria-hidden="true" className="size-4" />
                    ) : (
                      <EyeOffIcon aria-hidden="true" className="size-4" />
                    )}
                    <span>
                      {novel.isHidden
                        ? t("studio.novels.card.unhideButton")
                        : t("studio.novels.card.hideButton")}
                    </span>
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  disabled={isActionBusy}
                  onClick={() => setDeleteDialogOpen(true)}
                  className="w-full justify-start border-destructive-border text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                >
                  <Trash2Icon aria-hidden="true" className="size-4" />
                  <span>{t("studio.novels.card.deleteButton")}</span>
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      {novel ? (
        <ConfirmDialog
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
          title={t("studio.novels.deleteConfirm.title", { title: novel.title })}
          description={t("studio.novels.deleteConfirm.description")}
          confirmLabel={t("studio.novels.deleteConfirm.confirmLabel")}
          destructive
          requireTyping={novel.title}
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate()}
        />
      ) : null}
    </div>
  )
}
