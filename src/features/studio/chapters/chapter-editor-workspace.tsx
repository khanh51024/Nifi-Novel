"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  FileUpIcon,
  RefreshCwIcon,
  SaveIcon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react"

import { Banner } from "@/components/common/banner"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/error-state"
import { FormErrorSummary, FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { TextInput } from "@/components/common/text-input"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { StudioForbiddenState } from "@/features/studio/glossary/studio-guard"
import {
  CHAPTER_IMPORT_MAX_BYTES,
  type StudioChapterDetail,
} from "@/lib/contracts/studio"
import {
  CHAPTER_CONTENT_MAX,
  type ChapterUpdateInput,
} from "@/lib/schemas/studio"
import {
  InvalidUtf8Error,
  isWorkerAbortError,
  WorkerTimeoutError,
} from "@/lib/workers/run-worker-task"
import { splitChaptersFile } from "@/lib/workers/split-chapters-client"

import {
  ChapterDuplicateBadge,
  ChapterPendingRevisionBadge,
  ChapterStateBadge,
} from "./chapter-badges"
import {
  clearChapterDraft,
  countChapterChars,
  decodeUtf8TextFile,
  formatChapterDisplayTitle,
  normalizeChapterText,
  readChapterDraft,
  splitPlainTextParagraphs,
  writeChapterDraft,
  type LocalChapterDraft,
} from "./chapter-text-utils"
import {
  createStudioChapters,
  deleteStudioChapter,
  formatStudioDateTime,
  getStudioChapterDetail,
  getStudioNovelDetail,
  importStudioChaptersFile,
  studioChaptersQueryKeys,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  submitStudioChapters,
  updateStudioChapter,
  withdrawStudioChapter,
} from "./studio-chapters-api"
import { ChapterEditorSkeleton } from "./studio-chapters-skeletons"

export interface ChapterEditorWorkspaceProps {
  mode: "create" | "edit"
  chapterId: string | null
  novelId: string | null
}

interface ChapterFormValues {
  title: string
  label: string
  volume: string
  content: string
}

type ChapterFieldName = "title" | "label" | "volume" | "content"
type ChapterFieldErrors = Partial<Record<ChapterFieldName, string>>

const FIELD_IDS: Record<ChapterFieldName, string> = {
  title: "chapter-title",
  label: "chapter-label",
  volume: "chapter-volume",
  content: "chapter-content",
}

const EMPTY_FORM: ChapterFormValues = {
  title: "",
  label: "",
  volume: "",
  content: "",
}

const emptySubscribe = () => () => {}

function useIsClient(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

function detailToFormValues(detail: StudioChapterDetail): ChapterFormValues {
  return {
    title: detail.title ?? "",
    label: detail.label ?? "",
    volume: detail.volume !== null ? String(detail.volume) : "",
    content: detail.content,
  }
}

function formsEqual(a: ChapterFormValues, b: ChapterFormValues): boolean {
  return (
    a.title === b.title &&
    a.label === b.label &&
    a.volume === b.volume &&
    normalizeChapterText(a.content) === normalizeChapterText(b.content)
  )
}

function hasAnyDraftInput(values: ChapterFormValues): boolean {
  return (
    values.title.trim().length > 0 ||
    values.label.trim().length > 0 ||
    values.volume.trim().length > 0 ||
    values.content.trim().length > 0
  )
}

function parseNullableVolume(
  raw: string
): { valid: true; value: number | null } | { valid: false } {
  const trimmed = raw.trim()
  if (trimmed === "") return { valid: true, value: null }
  if (!/^\d+$/.test(trimmed)) return { valid: false }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < 1 || num > 999) {
    return { valid: false }
  }
  return { valid: true, value: num }
}

export function ChapterEditorWorkspace({
  mode,
  chapterId,
  novelId,
}: ChapterEditorWorkspaceProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const isClient = useIsClient()
  const draftScope =
    mode === "create" ? `moi:${novelId ?? "unknown"}` : (chapterId ?? "")

  const [draftEdits, setDraftEdits] = React.useState<{
    versionKey: string
    values: ChapterFormValues
  } | null>(null)
  const [handledDraftKeys, setHandledDraftKeys] = React.useState<
    Record<string, boolean>
  >({})
  const [autoSavedAt, setAutoSavedAt] = React.useState<string | null>(null)

  const [fieldErrors, setFieldErrors] = React.useState<ChapterFieldErrors>({})
  const [activeTab, setActiveTab] = React.useState<
    "write" | "preview" | "pendingRevision"
  >("write")

  const [isSaving, setIsSaving] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState<string | null>(null)
  const [isImportingTxt, setIsImportingTxt] = React.useState(false)
  const [importTimeoutFile, setImportTimeoutFile] = React.useState<File | null>(
    null
  )
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)
  const [leaveDialogOpen, setLeaveDialogOpen] = React.useState(false)

  const importAbortRef = React.useRef<AbortController | null>(null)
  const importRunIdRef = React.useRef(0)

  const cancelPendingImportTxt = React.useCallback(() => {
    importRunIdRef.current += 1
    importAbortRef.current?.abort()
    importAbortRef.current = null
  }, [])

  React.useEffect(() => {
    return () => {
      cancelPendingImportTxt()
    }
  }, [cancelPendingImportTxt])

  const [serverAlert, setServerAlert] = React.useState<{
    variant: "error" | "warning"
    title: string
    description: string
    showReload?: boolean
    showNovelLink?: boolean
  } | null>(null)

  const novelQuery = useQuery({
    queryKey: studioNovelsQueryKeys.detail(novelId ?? "unknown"),
    queryFn: () => getStudioNovelDetail(novelId!),
    enabled: novelId !== null,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })

  const chapterQuery = useQuery({
    queryKey: studioChaptersQueryKeys.detail(chapterId ?? "create"),
    queryFn: () => getStudioChapterDetail(chapterId!),
    enabled: mode === "edit" && chapterId !== null,
    retry: false,
  })

  const chapter = mode === "edit" ? (chapterQuery.data ?? null) : null
  const isReadOnly = mode === "edit" && chapter?.state === "pending"
  const isFormDisabled = !isClient || isReadOnly || isSaving

  const versionKey = React.useMemo(() => {
    if (mode === "create") {
      return `create:${novelId ?? ""}`
    }
    if (!chapter) return null
    return `edit:${chapter.id}:${chapter.updatedAt}:${chapter.state}:${chapter.pendingRevision?.id ?? "none"}`
  }, [mode, novelId, chapter])

  const baseline = React.useMemo<ChapterFormValues>(
    () => (mode === "edit" && chapter ? detailToFormValues(chapter) : EMPTY_FORM),
    [mode, chapter]
  )

  const form = React.useMemo<ChapterFormValues>(() => {
    if (draftEdits && versionKey && draftEdits.versionKey === versionKey) {
      return draftEdits.values
    }
    return baseline
  }, [draftEdits, versionKey, baseline])

  useCjkFonts(
    novelQuery.data?.sourceLang === "zh" ||
      (novelId === null && /[\u3400-\u9FFF]/.test(form.content))
  )

  const isDirty = React.useMemo(
    () => !formsEqual(form, baseline),
    [form, baseline]
  )

  const pendingLocalDraft = React.useMemo<LocalChapterDraft | null>(() => {
    if (!isClient || !versionKey || isReadOnly) return null
    if (handledDraftKeys[versionKey]) return null
    const saved = readChapterDraft(draftScope)
    if (!saved) return null
    if (mode === "create") {
      return hasAnyDraftInput(saved) ? saved : null
    }
    return !formsEqual(saved, baseline) ? saved : null
  }, [isClient, versionKey, isReadOnly, handledDraftKeys, draftScope, mode, baseline])

  const charCount = React.useMemo(
    () => countChapterChars(form.content),
    [form.content]
  )
  const isOverCharLimit = charCount > CHAPTER_CONTENT_MAX

  // Tự động lưu nháp vào localStorage khi có thay đổi chưa lưu
  React.useEffect(() => {
    if (!versionKey || isReadOnly || isSaving) return
    if (!isDirty) return

    const timer = window.setTimeout(() => {
      const saved = writeChapterDraft(draftScope, form)
      if (saved) {
        setAutoSavedAt(saved.savedAt)
      }
    }, 500)

    return () => window.clearTimeout(timer)
  }, [form, isDirty, isReadOnly, isSaving, draftScope, versionKey])

  // Cảnh báo trình duyệt (beforeunload) khi có thay đổi chưa lưu
  React.useEffect(() => {
    if (!isDirty || isReadOnly || isSaving) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [isDirty, isReadOnly, isSaving])

  const backHref = novelId
    ? `/studio/truyen/${encodeURIComponent(novelId)}/chuong`
    : "/studio"
  const backLabel = novelId
    ? t("studio.chapters.editor.backToChapters")
    : t("studio.chapters.editor.backToStudio")
  const novelEditHref = novelId
    ? `/studio/truyen/${encodeURIComponent(novelId)}`
    : "/studio"

  const invalidateAfterMutation = React.useCallback(async () => {
    const tasks: Array<Promise<unknown>> = []
    if (chapterId) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: studioChaptersQueryKeys.detail(chapterId),
        })
      )
    }
    if (novelId) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: studioChaptersQueryKeys.byNovel(novelId),
        }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId),
        })
      )
    }
    await Promise.all(tasks)
  }, [chapterId, novelId, queryClient])

  const markDraftHandled = React.useCallback(() => {
    if (!versionKey) return
    setHandledDraftKeys((prev) =>
      prev[versionKey] ? prev : { ...prev, [versionKey]: true }
    )
  }, [versionKey])

  const setFormValues = React.useCallback(
    (updater: (prev: ChapterFormValues) => ChapterFormValues) => {
      if (!versionKey) return
      markDraftHandled()
      setDraftEdits((prev) => {
        const current =
          prev && prev.versionKey === versionKey ? prev.values : baseline
        return { versionKey, values: updater(current) }
      })
    },
    [versionKey, baseline, markDraftHandled]
  )

  const updateField = <K extends keyof ChapterFormValues>(
    field: K,
    value: ChapterFormValues[K]
  ) => {
    setFormValues((prev) => ({ ...prev, [field]: value }))
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
    setServerAlert(null)
  }

  const handleRestoreDraft = () => {
    if (!pendingLocalDraft) return
    setFormValues(() => ({
      title: pendingLocalDraft.title,
      label: pendingLocalDraft.label,
      volume: pendingLocalDraft.volume,
      content: pendingLocalDraft.content,
    }))
    setAutoSavedAt(pendingLocalDraft.savedAt)
    notify.info(t("studio.chapters.editor.draftRestoredToast"))
  }

  const handleDiscardDraft = () => {
    clearChapterDraft(draftScope)
    markDraftHandled()
    setAutoSavedAt(null)
  }

  const runImportSingleTxt = React.useCallback(
    async (file: File) => {
      cancelPendingImportTxt()
      const controller = new AbortController()
      importAbortRef.current = controller
      const runId = importRunIdRef.current

      setImportTimeoutFile(null)
      setIsImportingTxt(true)

      try {
        const outcome = await splitChaptersFile(file, {
          maxChapters: 1,
          includeRawTextOnFallback: true,
          signal: controller.signal,
          serverFallback: novelId
            ? (fallbackFile, fallbackSignal) =>
                importStudioChaptersFile(novelId, fallbackFile, fallbackSignal)
            : undefined,
        })

        if (importRunIdRef.current !== runId) return

        const parsed = outcome.result
        const first = parsed.chapters[0]
        if (first && parsed.chapters.length === 1 && !parsed.truncated) {
          setFormValues((prev) => ({
            ...prev,
            title: prev.title.trim() ? prev.title : (first.title ?? ""),
            content: first.content,
          }))
        } else {
          const fallbackRaw =
            outcome.rawText ??
            (await decodeUtf8TextFile(file)).replace(/^\uFEFF/u, "")
          if (importRunIdRef.current !== runId) return
          setFormValues((prev) => ({
            ...prev,
            content: fallbackRaw,
          }))
        }
        setServerAlert(null)
        notify.success(
          t("studio.chapters.editor.importTxtSuccess", { name: file.name })
        )
      } catch (error) {
        if (isWorkerAbortError(error) || importRunIdRef.current !== runId) {
          return
        }
        if (error instanceof WorkerTimeoutError) {
          setImportTimeoutFile(file)
          notify.error(t("studio.chapters.import.parseTimeout"))
        } else if (error instanceof InvalidUtf8Error) {
          notify.error(t("studio.chapters.editor.importTxtError"))
        } else if (error instanceof StudioNovelsApiError) {
          notify.error(error.message)
        } else {
          notify.error(t("studio.chapters.editor.importTxtError"))
        }
      } finally {
        if (importRunIdRef.current === runId) {
          setIsImportingTxt(false)
        }
      }
    },
    [cancelPendingImportTxt, novelId, setFormValues]
  )

  const handleImportSingleTxt = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || isReadOnly) return

    if (!file.name.toLowerCase().endsWith(".txt")) {
      notify.error(t("studio.chapters.editor.importTxtError"))
      return
    }
    if (file.size > CHAPTER_IMPORT_MAX_BYTES) {
      notify.error(t("studio.chapters.editor.importTxtTooLarge"))
      return
    }

    await runImportSingleTxt(file)
  }

  const validateForm = (): {
    valid: boolean
    errors: ChapterFieldErrors
    normalized: {
      title: string | null
      label: string | null
      volume: number | null
      content: string
    }
  } => {
    const errors: ChapterFieldErrors = {}
    const titleTrimmed = normalizeChapterText(form.title).trim()
    if ([...titleTrimmed].length > 200) {
      errors.title = t("studio.chapters.editor.validation.titleTooLong")
    }

    const labelTrimmed = normalizeChapterText(form.label).trim()
    if ([...labelTrimmed].length > 50) {
      errors.label = t("studio.chapters.editor.validation.labelTooLong")
    }

    const volumeResult = parseNullableVolume(form.volume)
    if (!volumeResult.valid) {
      errors.volume = t("studio.chapters.editor.validation.volumeInvalid")
    }

    const normalizedContent = normalizeChapterText(form.content)
    const contentLen = [...normalizedContent].length
    if (contentLen === 0) {
      errors.content = t("studio.chapters.editor.validation.contentRequired")
    } else if (contentLen > CHAPTER_CONTENT_MAX) {
      errors.content = t("studio.chapters.editor.validation.contentTooLong", {
        count: formatNumber(contentLen),
      })
    }

    return {
      valid: Object.keys(errors).length === 0,
      errors,
      normalized: {
        title: titleTrimmed === "" ? null : titleTrimmed,
        label: labelTrimmed === "" ? null : labelTrimmed,
        volume: volumeResult.valid ? volumeResult.value : null,
        content: form.content,
      },
    }
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    if (isReadOnly || isSaving || isOverCharLimit) return

    const { valid, errors, normalized } = validateForm()
    if (!valid) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setServerAlert(null)
    setIsSaving(true)

    try {
      if (mode === "create") {
        if (!novelId) return
        const created = await createStudioChapters(novelId, {
          chapters: [
            {
              title: normalized.title,
              label: normalized.label,
              volume: normalized.volume,
              content: normalized.content,
            },
          ],
        })
        clearChapterDraft(draftScope)
        markDraftHandled()
        setDraftEdits(null)
        setAutoSavedAt(null)
        notify.success(t("studio.chapters.editor.messages.createSuccess"))
        await invalidateAfterMutation()
        const newId = created.ids[0]
        if (newId) {
          router.replace(
            `/studio/chuong/${encodeURIComponent(newId)}?novel=${encodeURIComponent(novelId)}`
          )
        } else {
          router.replace(backHref)
        }
        return
      }

      if (!chapterId) return

      // Chỉ gửi đúng các trường đã đổi (strict object, không gửi null thừa cho content)
      const baselineTitle = normalizeChapterText(baseline.title).trim() || null
      const baselineLabel = normalizeChapterText(baseline.label).trim() || null
      const baselineVolumeRes = parseNullableVolume(baseline.volume)
      const baselineVolume = baselineVolumeRes.valid
        ? baselineVolumeRes.value
        : null
      const baselineContentNorm = normalizeChapterText(baseline.content)
      const nextContentNorm = normalizeChapterText(normalized.content)

      const patch: ChapterUpdateInput = {}
      if (normalized.title !== baselineTitle) {
        patch.title = normalized.title
      }
      if (normalized.label !== baselineLabel) {
        patch.label = normalized.label
      }
      if (normalized.volume !== baselineVolume) {
        patch.volume = normalized.volume
      }
      if (nextContentNorm !== baselineContentNorm) {
        patch.content = normalized.content
      }

      if (Object.keys(patch).length === 0) {
        notify.info(t("studio.chapters.editor.messages.noChanges"))
        return
      }

      const result = await updateStudioChapter(chapterId, patch)
      clearChapterDraft(draftScope)
      markDraftHandled()
      setDraftEdits(null)
      setAutoSavedAt(null)

      if (result.applied === "revision") {
        notify.success(
          t("studio.chapters.editor.messages.updateRevisionSuccess")
        )
      } else {
        notify.success(t("studio.chapters.editor.messages.updateDirectSuccess"))
      }

      await invalidateAfterMutation()
      await chapterQuery.refetch()
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (Object.keys(error.fieldErrors).length > 0) {
          setFieldErrors(error.fieldErrors as ChapterFieldErrors)
        }
        if (error.status === 409) {
          setServerAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: `${error.message} ${t("studio.chapters.editor.conflictReloadHint")}`,
            showReload: true,
          })
        } else {
          setServerAlert({
            variant: "error",
            title: t("common.states.errorTitle"),
            description: error.message,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
    } finally {
      setIsSaving(false)
    }
  }

  const handleWithdraw = async () => {
    if (!chapterId || busyAction !== null) return
    setBusyAction("withdraw")
    setServerAlert(null)
    try {
      const result = await withdrawStudioChapter(chapterId)
      notify.success(
        result.withdrawn === "revision"
          ? t("studio.chapters.editor.messages.withdrawRevisionSuccess")
          : t("studio.chapters.editor.messages.withdrawSubmissionSuccess")
      )
      setDraftEdits(null)
      if (activeTab === "pendingRevision") {
        setActiveTab("write")
      }
      await invalidateAfterMutation()
      await chapterQuery.refetch()
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (error.status === 409) {
          setServerAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: error.message,
            showReload: true,
          })
        } else {
          setServerAlert({
            variant: "error",
            title: t("common.states.errorTitle"),
            description: error.message,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
    } finally {
      setBusyAction(null)
    }
  }

  const handleSubmitSingleChapter = async () => {
    if (!chapterId || !novelId || busyAction !== null) return
    setBusyAction("submit")
    setServerAlert(null)
    try {
      await submitStudioChapters(novelId, [chapterId])
      notify.success(t("studio.chapters.editor.messages.submitSuccess"))
      setDraftEdits(null)
      await invalidateAfterMutation()
      await chapterQuery.refetch()
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (error.status === 409 && error.problem.code !== "PENDING_REVIEW") {
          setServerAlert({
            variant: "warning",
            title: t("studio.chapters.bulk.submitNovelRequiredTitle"),
            description: `${error.message} ${t("studio.chapters.bulk.submitNovelRequiredHint")}`,
            showNovelLink: true,
            showReload: true,
          })
        } else if (error.status === 409) {
          setServerAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: error.message,
            showReload: true,
          })
        } else {
          setServerAlert({
            variant: "error",
            title: t("common.states.errorTitle"),
            description: error.message,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
    } finally {
      setBusyAction(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!chapterId || busyAction !== null) return
    setBusyAction("delete")
    try {
      await deleteStudioChapter(chapterId)
      clearChapterDraft(draftScope)
      notify.success(
        t("studio.chapters.delete.success", {
          title: chapter
            ? formatChapterDisplayTitle(chapter)
            : t("studio.chapters.editor.editHeading"),
        })
      )
      setDeleteDialogOpen(false)
      await invalidateAfterMutation()
      router.replace(backHref)
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        if (error.status === 409) {
          setServerAlert({
            variant: "warning",
            title: t("studio.chapters.editor.conflictBannerTitle"),
            description: error.message,
            showReload: true,
          })
        }
        notify.error(error.message)
      } else {
        notify.error(t("common.states.errorTitle"))
      }
      setDeleteDialogOpen(false)
    } finally {
      setBusyAction(null)
    }
  }

  const handleBackClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (isDirty && !isReadOnly && !isSaving) {
      event.preventDefault()
      setLeaveDialogOpen(true)
    }
  }

  if (mode === "edit") {
    if (
      chapterQuery.error instanceof StudioNovelsApiError &&
      chapterQuery.error.status === 403
    ) {
      return <StudioForbiddenState />
    }

    if (chapterQuery.isPending) {
      return <ChapterEditorSkeleton />
    }

    if (chapterQuery.isError || !chapter) {
      const err = chapterQuery.error
      const isNotFound =
        err instanceof StudioNovelsApiError && err.status === 404
      return (
        <ErrorState
          code={
            err instanceof StudioNovelsApiError ? err.problem.code : "INTERNAL"
          }
          requestId={
            err instanceof StudioNovelsApiError
              ? err.problem.requestId
              : undefined
          }
          title={
            isNotFound
              ? t("studio.chapters.editor.notFoundTitle")
              : t("studio.chapters.editor.errorTitle")
          }
          message={err instanceof Error ? err.message : undefined}
          onRetry={() => void chapterQuery.refetch()}
        />
      )
    }
  }

  const previewParagraphs = splitPlainTextParagraphs(form.content)
  const pendingRevisionParagraphs = chapter?.pendingRevisionContent
    ? splitPlainTextParagraphs(chapter.pendingRevisionContent)
    : []

  const contentErrorMessage = isOverCharLimit
    ? t("studio.chapters.editor.validation.contentTooLong", {
        count: formatNumber(charCount),
      })
    : fieldErrors.content

  const errorSummaryItems = Object.entries({
    ...fieldErrors,
    ...(isOverCharLimit ? { content: contentErrorMessage } : {}),
  })
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([field, message]) => ({
      id: FIELD_IDS[field as ChapterFieldName],
      message,
    }))

  const saveLabel =
    mode === "create"
      ? t("studio.chapters.editor.saveDraftButton")
      : chapter?.state === "approved"
        ? t("studio.chapters.editor.saveRevisionButton")
        : t("studio.chapters.editor.saveChangesButton")

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <Link
            href={backHref}
            onClick={handleBackClick}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ArrowLeftIcon aria-hidden="true" className="size-4" />
            <span>{backLabel}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              {mode === "create"
                ? t("studio.chapters.editor.createHeading")
                : `${t("studio.chapters.defaultTitle", { number: chapter!.number })}${
                    chapter?.title ? `: ${chapter.title}` : ""
                  }`}
            </h1>
            {chapter ? <ChapterStateBadge state={chapter.state} /> : null}
            {chapter?.pendingRevision ? <ChapterPendingRevisionBadge /> : null}
            {chapter?.duplicateWarning ? (
              <ChapterDuplicateBadge warning={chapter.duplicateWarning} />
            ) : null}
          </div>

          {mode === "edit" &&
          chapter &&
          (chapter.state !== "approved" ||
            chapter.pendingRevision !== null) ? (
            <div data-slot="chapter-editor-moderation-notice">
              <ModerationNotice
                targetType="chapter"
                targetId={chapter.id}
                novelId={novelId ?? undefined}
                hideEditAction
              />
            </div>
          ) : null}

          {autoSavedAt && isDirty && !isReadOnly ? (
            <p className="text-xs text-muted-foreground">
              {t("studio.chapters.editor.draftAutoSavedHint", {
                date: formatStudioDateTime(autoSavedAt),
              })}
            </p>
          ) : null}
        </div>

        {mode === "edit" && chapter ? (
          <div className="flex flex-wrap items-center gap-2">
            {novelId &&
            (chapter.state === "draft" || chapter.state === "rejected") &&
            !isDirty ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction !== null || isSaving}
                onClick={() => void handleSubmitSingleChapter()}
              >
                {busyAction === "submit" ? (
                  <Spinner size="sm" />
                ) : (
                  <SendIcon aria-hidden="true" className="size-3.5" />
                )}
                <span>{t("studio.chapters.editor.submitReviewButton")}</span>
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busyAction !== null || isSaving}
              onClick={() => setDeleteDialogOpen(true)}
              className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
            >
              <Trash2Icon aria-hidden="true" className="size-3.5" />
              <span>{t("studio.chapters.editor.deleteButton")}</span>
            </Button>
          </div>
        ) : null}
      </div>

      {/* Trạng thái chương đang chờ duyệt: chỉ đọc + nút Rút lại để sửa */}
      {chapter?.state === "pending" ? (
        <Banner
          variant="warning"
          title={t("studio.chapters.editor.pendingBannerTitle")}
          message={t("studio.chapters.editor.pendingBannerDesc")}
          className="rounded-lg border"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => void handleWithdraw()}
            >
              {busyAction === "withdraw" ? (
                <Spinner size="sm" />
              ) : (
                <Undo2Icon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("studio.chapters.editor.withdrawToEditButton")}</span>
            </Button>
          }
        />
      ) : null}

      {/* Trạng thái chương công khai: banner bản sửa + bản sửa chờ duyệt */}
      {chapter?.state === "approved" ? (
        <Banner
          variant="info"
          title={t("studio.chapters.editor.approvedBannerTitle")}
          message={t("studio.chapters.editor.approvedBannerDesc")}
          className="rounded-lg border"
        />
      ) : null}

      {chapter?.pendingRevision ? (
        <InlineAlert
          variant="info"
          title={t("studio.chapters.editor.approvedHasRevisionBannerTitle")}
          description={t(
            "studio.chapters.editor.approvedHasRevisionBannerDesc",
            {
              date: formatStudioDateTime(chapter.pendingRevision.createdAt),
            }
          )}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => void handleWithdraw()}
            >
              {busyAction === "withdraw" ? (
                <Spinner size="sm" />
              ) : (
                <Undo2Icon aria-hidden="true" className="size-3.5" />
              )}
              <span>{t("studio.chapters.editor.withdrawRevisionButton")}</span>
            </Button>
          }
        />
      ) : null}

      {/* Lý do từ chối */}
      {chapter?.state === "rejected" && chapter.lastDecision ? (
        <InlineAlert
          variant="error"
          title={t("studio.chapters.editor.rejectedTitle")}
          description={
            <p className="whitespace-pre-wrap break-words">
              {chapter.lastDecision.reason?.trim() ||
                t("studio.chapters.editor.rejectedDefaultReason")}
            </p>
          }
        />
      ) : null}

      {/* Cảnh báo trùng lặp (không chặn thao tác) */}
      {chapter?.duplicateWarning ? (
        <InlineAlert
          variant="warning"
          title={t("studio.chapters.duplicateAlertTitle")}
          description={
            chapter.duplicateWarning.kind === "exact"
              ? t("studio.chapters.duplicateExactDesc")
              : t("studio.chapters.duplicateNearDesc", {
                  distance: formatNumber(chapter.duplicateWarning.distance),
                })
          }
        />
      ) : null}

      {/* Khôi phục bản nháp cục bộ từ localStorage */}
      {pendingLocalDraft ? (
        <InlineAlert
          variant="info"
          title={t("studio.chapters.editor.draftRestoreTitle")}
          description={t("studio.chapters.editor.draftRestoreDesc", {
            date: formatStudioDateTime(pendingLocalDraft.savedAt),
          })}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={handleRestoreDraft}
              >
                {t("studio.chapters.editor.draftRestoreButton")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDiscardDraft}
              >
                {t("studio.chapters.editor.draftDiscardButton")}
              </Button>
            </div>
          }
        />
      ) : null}

      {/* Thông báo lỗi máy chủ / 409 xung đột */}
      {serverAlert ? (
        <InlineAlert
          variant={serverAlert.variant}
          title={serverAlert.title}
          description={serverAlert.description}
          action={
            serverAlert.showReload || serverAlert.showNovelLink ? (
              <div className="flex flex-wrap items-center gap-2">
                {serverAlert.showNovelLink ? (
                  <Button asChild size="sm">
                    <Link href={novelEditHref}>
                      {t("studio.chapters.list.goToNovelButton")}
                    </Link>
                  </Button>
                ) : null}
                {serverAlert.showReload && mode === "edit" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setServerAlert(null)
                      setDraftEdits(null)
                      void chapterQuery.refetch()
                    }}
                  >
                    <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("studio.chapters.editor.reloadButton")}</span>
                  </Button>
                ) : null}
              </div>
            ) : undefined
          }
        />
      ) : null}

      <FormErrorSummary errors={errorSummaryItems} />

      <form
        data-hydrated={isClient ? "true" : undefined}
        onSubmit={(event) => void handleSave(event)}
        className="space-y-6"
      >
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <FormField
                  htmlFor={FIELD_IDS.title}
                  label={t("studio.chapters.editor.fields.titleLabel")}
                  hint={t("studio.chapters.editor.fields.titleHint")}
                  error={fieldErrors.title}
                >
                  <TextInput
                    value={form.title}
                    maxLength={200}
                    disabled={isFormDisabled}
                    placeholder={t(
                      "studio.chapters.editor.fields.titlePlaceholder"
                    )}
                    onChange={(event) =>
                      updateField("title", event.target.value)
                    }
                  />
                </FormField>
              </div>

              <div className="sm:col-span-4">
                <FormField
                  htmlFor={FIELD_IDS.label}
                  label={t("studio.chapters.editor.fields.labelLabel")}
                  hint={t("studio.chapters.editor.fields.labelHint")}
                  error={fieldErrors.label}
                >
                  <TextInput
                    value={form.label}
                    maxLength={50}
                    disabled={isFormDisabled}
                    placeholder={t(
                      "studio.chapters.editor.fields.labelPlaceholder"
                    )}
                    onChange={(event) =>
                      updateField("label", event.target.value)
                    }
                  />
                </FormField>
              </div>

              <div className="sm:col-span-2">
                <FormField
                  htmlFor={FIELD_IDS.volume}
                  label={t("studio.chapters.editor.fields.volumeLabel")}
                  hint={t("studio.chapters.editor.fields.volumeHint")}
                  error={fieldErrors.volume}
                >
                  <TextInput
                    inputMode="numeric"
                    value={form.volume}
                    disabled={isFormDisabled}
                    placeholder={t(
                      "studio.chapters.editor.fields.volumePlaceholder"
                    )}
                    onChange={(event) =>
                      updateField("volume", event.target.value)
                    }
                  />
                </FormField>
              </div>
            </div>

            <Tabs
              value={activeTab}
              onValueChange={(value) =>
                setActiveTab(value as "write" | "preview" | "pendingRevision")
              }
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList className="h-auto flex-wrap">
                  <TabsTrigger value="write">
                    {t("studio.chapters.editor.tabs.write")}
                  </TabsTrigger>
                  <TabsTrigger value="preview">
                    {t("studio.chapters.editor.tabs.preview")}
                  </TabsTrigger>
                  {chapter?.pendingRevision ? (
                    <TabsTrigger value="pendingRevision">
                      {t("studio.chapters.editor.tabs.pendingRevision")}
                    </TabsTrigger>
                  ) : null}
                </TabsList>

                <div className="flex flex-wrap items-center gap-2">
                  {!isReadOnly ? (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,text/plain"
                        onChange={(event) => void handleImportSingleTxt(event)}
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!isClient || isSaving}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {isImportingTxt ? (
                          <Spinner size="sm" />
                        ) : (
                          <FileUpIcon aria-hidden="true" className="size-3.5" />
                        )}
                        <span>
                          {isImportingTxt
                            ? t("studio.chapters.import.parsingLocal")
                            : t("studio.chapters.editor.importTxtButton")}
                        </span>
                      </Button>
                    </>
                  ) : null}

                  <span
                    aria-live="polite"
                    className={
                      isOverCharLimit
                        ? "text-xs font-semibold text-destructive-text tabular-nums"
                        : "text-xs text-muted-foreground tabular-nums"
                    }
                  >
                    {t("studio.chapters.charCounter", {
                      count: formatNumber(charCount),
                      max: formatNumber(CHAPTER_CONTENT_MAX),
                    })}
                  </span>
                </div>
              </div>

              {importTimeoutFile && !isImportingTxt ? (
                <InlineAlert
                  variant="error"
                  description={t("studio.chapters.import.parseTimeout")}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void runImportSingleTxt(importTimeoutFile)}
                    >
                      <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                      <span>{t("studio.chapters.import.retryParseButton")}</span>
                    </Button>
                  }
                />
              ) : null}

              <TabsContent value="write" className="space-y-2">
                <FormField
                  htmlFor={FIELD_IDS.content}
                  label={t("studio.chapters.editor.fields.contentLabel")}
                  required
                  hint={t("studio.chapters.editor.fields.contentHint")}
                  error={contentErrorMessage}
                >
                  <Textarea
                    rows={18}
                    value={form.content}
                    readOnly={isReadOnly}
                    disabled={isFormDisabled}
                    placeholder={t(
                      "studio.chapters.editor.fields.contentPlaceholder"
                    )}
                    onChange={(event) =>
                      updateField("content", event.target.value)
                    }
                    className="min-h-80 font-sans text-base leading-relaxed"
                  />
                </FormField>
              </TabsContent>

              <TabsContent value="preview">
                <div className="min-h-80 space-y-4 rounded-lg border border-border bg-background p-5 sm:p-7">
                  <div className="space-y-1 border-b border-border pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-foreground">
                        {form.title.trim() ||
                          (chapter
                            ? formatChapterDisplayTitle(chapter)
                            : t("studio.chapters.editor.createHeading"))}
                      </h2>
                      {form.label.trim() ? (
                        <Badge variant="secondary">{form.label.trim()}</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t("studio.chapters.editor.preview.paragraphCount", {
                        count: formatNumber(previewParagraphs.length),
                      })}
                    </p>
                  </div>

                  {previewParagraphs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("studio.chapters.editor.preview.empty")}
                    </p>
                  ) : (
                    <article className="space-y-4 text-base leading-8 text-foreground">
                      {previewParagraphs.map((paragraph, index) => (
                        <p
                          key={index}
                          className="whitespace-pre-line break-words"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </article>
                  )}
                </div>
              </TabsContent>

              {chapter?.pendingRevision ? (
                <TabsContent value="pendingRevision">
                  <div className="min-h-80 space-y-4 rounded-lg border border-info-border bg-info-bg/20 p-5 sm:p-7">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <ChapterPendingRevisionBadge />
                      <span className="text-xs text-muted-foreground">
                        {formatStudioDateTime(
                          chapter.pendingRevision.createdAt
                        )}
                      </span>
                    </div>

                    {pendingRevisionParagraphs.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {t(
                          "studio.chapters.editor.preview.pendingRevisionEmpty"
                        )}
                      </p>
                    ) : (
                      <article className="space-y-4 text-base leading-8 text-foreground">
                        {pendingRevisionParagraphs.map((paragraph, index) => (
                          <p
                            key={index}
                            className="whitespace-pre-line break-words"
                          >
                            {paragraph}
                          </p>
                        ))}
                      </article>
                    )}
                  </div>
                </TabsContent>
              ) : null}
            </Tabs>

            {!isReadOnly ? (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                <Button
                  type="submit"
                  disabled={
                    !isClient ||
                    isSaving ||
                    isOverCharLimit ||
                    busyAction !== null
                  }
                >
                  {isSaving ? (
                    <Spinner size="sm" />
                  ) : (
                    <SaveIcon aria-hidden="true" className="size-4" />
                  )}
                  <span>
                    {isSaving
                      ? t("studio.chapters.editor.savingButton")
                      : saveLabel}
                  </span>
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </form>

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && busyAction !== "delete") {
            setDeleteDialogOpen(false)
          }
        }}
        title={t("studio.chapters.delete.title")}
        description={t("studio.chapters.delete.description", {
          title: chapter
            ? formatChapterDisplayTitle(chapter)
            : t("studio.chapters.editor.editHeading"),
        })}
        confirmLabel={t("studio.chapters.delete.confirmLabel")}
        destructive
        loading={busyAction === "delete"}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={leaveDialogOpen}
        onOpenChange={setLeaveDialogOpen}
        title={t("studio.chapters.editor.leaveDialog.title")}
        description={t("studio.chapters.editor.leaveDialog.description")}
        confirmLabel={t("studio.chapters.editor.leaveDialog.confirmLabel")}
        cancelLabel={t("studio.chapters.editor.leaveDialog.cancelLabel")}
        onConfirm={() => {
          setLeaveDialogOpen(false)
          router.push(backHref)
        }}
      />
    </div>
  )
}
