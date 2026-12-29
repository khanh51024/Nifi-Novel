"use client"

import "@/components/i18n/register-translationProfile"

import * as React from "react"
import {
  LanguagesIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
  formatTranslationProblem,
  formatVietnamResetTime,
  parseReaderProblem,
} from "@/features/reader/reader-api"
import {
  isPrivateQuotaExhausted,
  usePrivateTranslationStore,
} from "@/features/reader/use-private-translation"
import {
  translationQuotaSchema,
  type TranslationQuota,
} from "@/lib/contracts/translation"
import {
  MAX_TRANSLATION_PROFILE_CONTEXT,
  translationProfileInputSchema,
  translationProfileSchema,
  type TranslationProfile,
} from "@/lib/contracts/translation-profile"

/** Matches migration 20261219000014 `translation_profile.max_terms_per_novel` default. */
const MAX_TERMS_PER_NOVEL = 300
const MAX_TERM_SOURCE = 100
const MAX_TERM_TARGET = 200

/**
 * Matches Postgres generated column in migration 20261219000014:
 * `lower(normalize(regexp_replace(source, '^[[:space:]]+|[[:space:]]+$', '', 'g')))`
 */
export function normalizeProfileTermSource(source: string): string {
  return source.trim().normalize("NFC").toLowerCase()
}

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  )
}

interface DraftTerm {
  key: string
  source: string
  target: string
}

interface ProfileDraft {
  enabled: boolean
  useSharedGlossary: boolean
  context: string
  terms: DraftTerm[]
}

interface SavedSnapshot {
  version: number
  enabled: boolean
  useSharedGlossary: boolean
  context: string
  terms: Array<{ source: string; target: string }>
}

function createDefaultSnapshot(): SavedSnapshot {
  return {
    version: 0,
    enabled: true,
    useSharedGlossary: true,
    context: "",
    terms: [],
  }
}

function makeTermKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `term-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function draftFromSnapshot(snapshot: SavedSnapshot): ProfileDraft {
  return {
    enabled: snapshot.enabled,
    useSharedGlossary: snapshot.useSharedGlossary,
    context: snapshot.context,
    terms: snapshot.terms.map((item) => ({
      key: makeTermKey(),
      source: item.source,
      target: item.target,
    })),
  }
}

function snapshotFromProfile(profile: TranslationProfile | null): SavedSnapshot {
  if (!profile) return createDefaultSnapshot()
  return {
    version: profile.version,
    enabled: profile.enabled,
    useSharedGlossary: profile.useSharedGlossary,
    context: profile.context,
    terms: profile.terms.map((item) => ({
      source: item.source,
      target: item.target,
    })),
  }
}

function isDraftDirty(draft: ProfileDraft, saved: SavedSnapshot): boolean {
  if (
    draft.enabled !== saved.enabled ||
    draft.useSharedGlossary !== saved.useSharedGlossary ||
    draft.context !== saved.context ||
    draft.terms.length !== saved.terms.length
  ) {
    return true
  }
  for (let i = 0; i < draft.terms.length; i += 1) {
    if (
      draft.terms[i].source !== saved.terms[i].source ||
      draft.terms[i].target !== saved.terms[i].target
    ) {
      return true
    }
  }
  return false
}

export interface TranslationProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  novelId: string
  novelTitle: string
  /** Provided on chapter reader so quota panel displays chapter character estimate before translating. */
  chapterCharCount?: number
  /** True when current chapter has an unfinished, non-stale private translation (resuming is free). */
  isPrivateResumable?: boolean
  /** True when current chapter already has a private translation (triggers force-retranslate confirmation). */
  hasExistingPrivateTranslation?: boolean
  onStartPrivateTranslation?: (options: { force: boolean }) => void
  onProfileSaved?: (profile: TranslationProfile) => void
  onProfileDeleted?: (novelId: string) => void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

export function TranslationProfileDialog({
  open,
  onOpenChange,
  novelId,
  novelTitle,
  chapterCharCount,
  isPrivateResumable = false,
  hasExistingPrivateTranslation = false,
  onStartPrivateTranslation,
  onProfileSaved,
  onProfileDeleted,
  returnFocusToRef,
}: TranslationProfileDialogProps) {
  const [retryCount, setRetryCount] = React.useState(0)
  const [fetchedKey, setFetchedKey] = React.useState<string | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [quotaError, setQuotaError] = React.useState(false)
  const [quota, setQuota] = React.useState<TranslationQuota | null>(null)

  const [savedSnapshot, setSavedSnapshot] = React.useState<SavedSnapshot>(
    createDefaultSnapshot
  )
  const [draft, setDraft] = React.useState<ProfileDraft>(() =>
    draftFromSnapshot(createDefaultSnapshot())
  )

  /** Ô thuật ngữ đã được phép hiện lỗi (đã rời ô hoặc đã bấm Lưu); dòng mới thêm chưa báo đỏ ngay. */
  const [touchedTermFields, setTouchedTermFields] = React.useState<
    ReadonlySet<string>
  >(() => new Set())
  const markTermFieldsTouched = React.useCallback((fields: string[]) => {
    setTouchedTermFields((prev) =>
      fields.every((field) => prev.has(field))
        ? prev
        : new Set([...prev, ...fields])
    )
  }, [])

  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [hasConflict409, setHasConflict409] = React.useState(false)
  const [isSaving, setIsSaving] = React.useState(false)
  const [isOverwriting, setIsOverwriting] = React.useState(false)
  const [isReloading, setIsReloading] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [announcement, setAnnouncement] = React.useState("")

  const [unsavedConfirmOpen, setUnsavedConfirmOpen] = React.useState(false)
  const [reloadConfirmOpen, setReloadConfirmOpen] = React.useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false)
  const [retranslateConfirmOpen, setRetranslateConfirmOpen] =
    React.useState(false)

  const loadAbortRef = React.useRef<AbortController | null>(null)
  const formId = React.useId()

  React.useEffect(() => {
    usePrivateTranslationStore.getState().setProfileDialogOpen(open)
    return () => {
      usePrivateTranslationStore.getState().setProfileDialogOpen(false)
    }
  }, [open])

  const requestKey = `${novelId}:${retryCount}`
  const loading = open && fetchedKey !== requestKey

  const closeDialogCleanly = React.useCallback(() => {
    loadAbortRef.current?.abort()
    setUnsavedConfirmOpen(false)
    setReloadConfirmOpen(false)
    setDeleteConfirmOpen(false)
    setRetranslateConfirmOpen(false)
    setFetchedKey(null)
    onOpenChange(false)
  }, [onOpenChange])

  React.useEffect(() => {
    if (!open) {
      loadAbortRef.current?.abort()
      return
    }

    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller

    void (async () => {
      try {
        const [profileRes, quotaRes] = await Promise.all([
          fetch(
            `/api/v1/me/translation-profiles/${encodeURIComponent(novelId)}`,
            {
              method: "GET",
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            }
          ),
          fetch("/api/v1/me/translation-quota", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).catch(() => null),
        ])

        if (controller.signal.aborted) return

        setSubmitError(null)
        setHasConflict409(false)

        if (quotaRes && quotaRes.ok) {
          const rawQuota: unknown = await quotaRes.json()
          if (controller.signal.aborted) return
          const parsedQuota = translationQuotaSchema.safeParse(rawQuota)
          if (parsedQuota.success) {
            setQuota(parsedQuota.data)
            setQuotaError(false)
            usePrivateTranslationStore.getState().setQuota(parsedQuota.data)
          } else {
            setQuotaError(true)
          }
        } else {
          setQuotaError(true)
        }

        if (!profileRes.ok) {
          const problem = await parseReaderProblem(
            profileRes,
            t("translationProfile.dialog.loadErrorTitle")
          )
          if (controller.signal.aborted) return
          setLoadError(formatTranslationProblem(problem))
          setFetchedKey(requestKey)
          return
        }

        const rawProfile: unknown = await profileRes.json()
        if (controller.signal.aborted) return

        let parsedProfile: TranslationProfile | null = null
        if (rawProfile !== null) {
          const result = translationProfileSchema.safeParse(rawProfile)
          if (!result.success) {
            setLoadError(t("translationProfile.dialog.loadErrorTitle"))
            setFetchedKey(requestKey)
            return
          }
          parsedProfile = result.data
        }

        const nextSnapshot = snapshotFromProfile(parsedProfile)
        setLoadError(null)
        setSavedSnapshot(nextSnapshot)
        setDraft(draftFromSnapshot(nextSnapshot))
        usePrivateTranslationStore.getState().setProfile(novelId, parsedProfile)
        setFetchedKey(requestKey)
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return
        setLoadError(t("errors.NETWORK"))
        setFetchedKey(requestKey)
      }
    })()

    return () => {
      controller.abort()
    }
  }, [novelId, open, requestKey])

  const isDirty = React.useMemo(
    () => isDraftDirty(draft, savedSnapshot),
    [draft, savedSnapshot]
  )

  const contextLength = [...draft.context].length
  const contextHasNull = draft.context.includes("\0")
  const contextError = contextHasNull
    ? t("translationProfile.dialog.contextNullCharError")
    : contextLength > MAX_TRANSLATION_PROFILE_CONTEXT
      ? t("translationProfile.dialog.contextTooLongError", {
          max: formatNumber(MAX_TRANSLATION_PROFILE_CONTEXT),
        })
      : null

  const duplicateKeys = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const term of draft.terms) {
      const normalized = normalizeProfileTermSource(term.source)
      if (!normalized) continue
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1)
    }
    const dupes = new Set<string>()
    for (const term of draft.terms) {
      const normalized = normalizeProfileTermSource(term.source)
      if (normalized && (counts.get(normalized) ?? 0) > 1) {
        dupes.add(term.key)
      }
    }
    return dupes
  }, [draft.terms])

  const termValidationErrors = React.useMemo(() => {
    const errors = new Map<string, { source?: string; target?: string }>()
    for (const term of draft.terms) {
      const rowErr: { source?: string; target?: string } = {}
      const srcLen = [...term.source].length
      const tgtLen = [...term.target].length

      if (
        term.source.trim().length === 0 ||
        srcLen > MAX_TERM_SOURCE ||
        term.source.includes("\0")
      ) {
        rowErr.source = t("translationProfile.dialog.termSourceRequired")
      } else if (duplicateKeys.has(term.key)) {
        rowErr.source = t("translationProfile.dialog.termDuplicateError")
      }

      if (
        term.target.trim().length === 0 ||
        tgtLen > MAX_TERM_TARGET ||
        term.target.includes("\0")
      ) {
        rowErr.target = t("translationProfile.dialog.termTargetRequired")
      }

      if (rowErr.source || rowErr.target) {
        errors.set(term.key, rowErr)
      }
    }
    return errors
  }, [draft.terms, duplicateKeys])

  const termsLimitExceeded = draft.terms.length > MAX_TERMS_PER_NOVEL

  const validateDraft = React.useCallback((): {
    ok: true
    terms: Array<{ source: string; target: string }>
  } | { ok: false; message: string } => {
    if (contextError) {
      return { ok: false, message: contextError }
    }
    if (termsLimitExceeded) {
      return {
        ok: false,
        message: t("translationProfile.dialog.termsMaxError", {
          max: formatNumber(MAX_TERMS_PER_NOVEL),
        }),
      }
    }
    markTermFieldsTouched(
      draft.terms.flatMap((row) => [`${row.key}:source`, `${row.key}:target`])
    )
    for (let i = 0; i < draft.terms.length; i += 1) {
      const row = draft.terms[i]
      const err = termValidationErrors.get(row.key)
      if (err) {
        return {
          ok: false,
          message: t("translationProfile.dialog.termsInvalidRow", {
            index: formatNumber(i + 1),
            reason: err.source ?? err.target ?? "",
          }),
        }
      }
    }

    const terms = draft.terms.map((item) => ({
      source: item.source,
      target: item.target,
    }))
    const parsed = translationProfileInputSchema.safeParse({
      version: savedSnapshot.version,
      context: draft.context,
      enabled: draft.enabled,
      useSharedGlossary: draft.useSharedGlossary,
      terms,
    })
    if (!parsed.success) {
      return {
        ok: false,
        message: t("translationProfile.dialog.errorFallback"),
      }
    }
    return { ok: true, terms }
  }, [
    contextError,
    draft.context,
    draft.enabled,
    draft.terms,
    draft.useSharedGlossary,
    savedSnapshot.version,
    markTermFieldsTouched,
    termValidationErrors,
    termsLimitExceeded,
  ])

  const sendPutProfile = React.useCallback(
    async (versionToSend: number, terms: Array<{ source: string; target: string }>) => {
      const response = await fetch(
        `/api/v1/me/translation-profiles/${encodeURIComponent(novelId)}`,
        {
          method: "PUT",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            version: versionToSend,
            context: draft.context,
            enabled: draft.enabled,
            useSharedGlossary: draft.useSharedGlossary,
            terms,
          }),
        }
      )

      if (response.status === 409) {
        return { kind: "conflict" as const }
      }

      if (!response.ok) {
        const problem = await parseReaderProblem(
          response,
          t("translationProfile.dialog.errorFallback")
        )
        return {
          kind: "error" as const,
          problem,
          message: formatTranslationProblem(problem),
        }
      }

      const raw: unknown = await response.json()
      const parsed = translationProfileSchema.safeParse(raw)
      if (!parsed.success) {
        return {
          kind: "error" as const,
          problem: { code: "INTERNAL" as const },
          message: t("translationProfile.dialog.errorFallback"),
        }
      }

      return { kind: "ok" as const, profile: parsed.data }
    },
    [draft.context, draft.enabled, draft.useSharedGlossary, novelId]
  )

  const handleSave = React.useCallback(
    async (options?: { triggerTranslateAfter?: boolean }): Promise<boolean> => {
      if (isSaving || isOverwriting || isDeleting) return false
      const validated = validateDraft()
      if (!validated.ok) {
        setSubmitError(validated.message)
        return false
      }

      setSubmitError(null)
      setIsSaving(true)

      try {
        const result = await sendPutProfile(savedSnapshot.version, validated.terms)

        if (result.kind === "conflict") {
          setHasConflict409(true)
          setAnnouncement(t("translationProfile.dialog.conflictTitle"))
          return false
        }

        if (result.kind === "error") {
          setSubmitError(result.message)
          notify.fromProblem(result.problem)
          return false
        }

        const nextSnapshot = snapshotFromProfile(result.profile)
        setSavedSnapshot(nextSnapshot)
        setDraft(draftFromSnapshot(nextSnapshot))
        setHasConflict409(false)
        setSubmitError(null)
        usePrivateTranslationStore.getState().setProfile(novelId, result.profile)
        onProfileSaved?.(result.profile)
        const successMsg = t("translationProfile.dialog.saveSuccessToast")
        setAnnouncement(successMsg)
        notify.success(successMsg)

        if (options?.triggerTranslateAfter && onStartPrivateTranslation) {
          // A saved change makes any existing private translation stale, even an unfinished one.
          if (hasExistingPrivateTranslation) {
            setRetranslateConfirmOpen(true)
          } else {
            closeDialogCleanly()
            onStartPrivateTranslation({ force: false })
          }
        }
        return true
      } catch {
        const msg = t("errors.NETWORK")
        setSubmitError(msg)
        notify.fromProblem({ code: "NETWORK" })
        return false
      } finally {
        setIsSaving(false)
      }
    },
    [
      closeDialogCleanly,
      hasExistingPrivateTranslation,
      isDeleting,
      isOverwriting,
      isSaving,
      novelId,
      onProfileSaved,
      onStartPrivateTranslation,
      savedSnapshot.version,
      sendPutProfile,
      validateDraft,
    ]
  )

  const handleReloadLatest = React.useCallback(async () => {
    setIsReloading(true)
    setSubmitError(null)
    try {
      const response = await fetch(
        `/api/v1/me/translation-profiles/${encodeURIComponent(novelId)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }
      )
      if (!response.ok) {
        const problem = await parseReaderProblem(
          response,
          t("translationProfile.dialog.loadErrorTitle")
        )
        setSubmitError(formatTranslationProblem(problem))
        notify.fromProblem(problem)
        return
      }
      const raw: unknown = await response.json()
      const parsedProfile =
        raw === null ? null : translationProfileSchema.parse(raw)
      const nextSnapshot = snapshotFromProfile(parsedProfile)
      setSavedSnapshot(nextSnapshot)
      setDraft(draftFromSnapshot(nextSnapshot))
      setHasConflict409(false)
      setReloadConfirmOpen(false)
      usePrivateTranslationStore.getState().setProfile(novelId, parsedProfile)
      const msg = t("translationProfile.dialog.reloadSuccessToast")
      setAnnouncement(msg)
      notify.info(msg)
    } catch {
      const msg = t("errors.NETWORK")
      setSubmitError(msg)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsReloading(false)
    }
  }, [novelId])

  const handleOverwriteConflict = React.useCallback(async () => {
    if (isOverwriting || isSaving || isDeleting) return
    const validated = validateDraft()
    if (!validated.ok) {
      setSubmitError(validated.message)
      return
    }

    setIsOverwriting(true)
    setSubmitError(null)
    try {
      const latestRes = await fetch(
        `/api/v1/me/translation-profiles/${encodeURIComponent(novelId)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }
      )
      if (!latestRes.ok) {
        const problem = await parseReaderProblem(
          latestRes,
          t("translationProfile.dialog.errorFallback")
        )
        setSubmitError(formatTranslationProblem(problem))
        notify.fromProblem(problem)
        return
      }
      const latestRaw: unknown = await latestRes.json()
      const latestProfile =
        latestRaw === null ? null : translationProfileSchema.parse(latestRaw)
      const latestVersion = latestProfile?.version ?? 0

      const result = await sendPutProfile(latestVersion, validated.terms)
      if (result.kind === "conflict") {
        setHasConflict409(true)
        setAnnouncement(t("translationProfile.dialog.conflictTitle"))
        return
      }
      if (result.kind === "error") {
        setSubmitError(result.message)
        notify.fromProblem(result.problem)
        return
      }

      const nextSnapshot = snapshotFromProfile(result.profile)
      setSavedSnapshot(nextSnapshot)
      setDraft(draftFromSnapshot(nextSnapshot))
      setHasConflict409(false)
      usePrivateTranslationStore.getState().setProfile(novelId, result.profile)
      onProfileSaved?.(result.profile)
      const msg = t("translationProfile.dialog.saveSuccessToast")
      setAnnouncement(msg)
      notify.success(msg)
    } catch {
      const msg = t("errors.NETWORK")
      setSubmitError(msg)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsOverwriting(false)
    }
  }, [
    isDeleting,
    isOverwriting,
    isSaving,
    novelId,
    onProfileSaved,
    sendPutProfile,
    validateDraft,
  ])

  const handleDeleteProfile = React.useCallback(async () => {
    if (isDeleting) return
    setIsDeleting(true)
    setSubmitError(null)
    try {
      const response = await fetch(
        `/api/v1/me/translation-profiles/${encodeURIComponent(novelId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )
      if (!response.ok) {
        const problem = await parseReaderProblem(
          response,
          t("translationProfile.dialog.errorFallback")
        )
        setSubmitError(formatTranslationProblem(problem))
        notify.fromProblem(problem)
        return
      }
      const empty = createDefaultSnapshot()
      setSavedSnapshot(empty)
      setDraft(draftFromSnapshot(empty))
      setDeleteConfirmOpen(false)
      setHasConflict409(false)
      usePrivateTranslationStore.getState().setProfile(novelId, null)
      onProfileDeleted?.(novelId)
      notify.success(t("translationProfile.dialog.deleteSuccessToast"))
      closeDialogCleanly()
    } catch {
      const msg = t("errors.NETWORK")
      setSubmitError(msg)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setIsDeleting(false)
    }
  }, [closeDialogCleanly, isDeleting, novelId, onProfileDeleted])

  const requestClose = React.useCallback(() => {
    if (isSaving || isOverwriting || isDeleting) return
    if (isDirty) {
      setUnsavedConfirmOpen(true)
      return
    }
    closeDialogCleanly()
  }, [closeDialogCleanly, isDeleting, isDirty, isOverwriting, isSaving])

  const handleDialogOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        requestClose()
        return
      }
      onOpenChange(true)
    },
    [onOpenChange, requestClose]
  )

  const featureDisabled = quota !== null && !quota.privateTranslationEnabled
  const showReaderTranslateSection =
    chapterCharCount !== undefined && Boolean(onStartPrivateTranslation)
  // Resuming is free only while the profile is unchanged; saving edits forces a new run.
  const canResumeFree = isPrivateResumable && !isDirty
  const quotaExhausted =
    showReaderTranslateSection &&
    !canResumeFree &&
    isPrivateQuotaExhausted(quota, chapterCharCount)

  const charsRemaining = quota
    ? Math.max(0, quota.charsLimit - quota.charsUsed)
    : 0
  const chaptersRemaining = quota
    ? Math.max(0, quota.privateChaptersLimit - quota.privateChaptersUsed)
    : 0
  const formattedResetTime = quota ? formatVietnamResetTime(quota.resetsAt) : ""

  const handleTranslateClick = () => {
    if (quotaExhausted || featureDisabled || !draft.enabled) return
    if (isDirty) {
      void handleSave({ triggerTranslateAfter: true })
      return
    }
    if (hasExistingPrivateTranslation && !isPrivateResumable) {
      setRetranslateConfirmOpen(true)
      return
    }
    closeDialogCleanly()
    onStartPrivateTranslation?.({ force: false })
  }

  const translateActionLabel = isDirty
    ? t("translationProfile.dialog.saveAndTranslateButton")
    : isPrivateResumable
      ? t("translationProfile.dialog.continueNowButton")
      : hasExistingPrivateTranslation
        ? t("translationProfile.dialog.retranslateNowButton")
        : t("translationProfile.dialog.translateNowButton")

  return (
    <>
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
          onCloseAutoFocus={(event) => {
            const trigger = returnFocusToRef?.current
            if (trigger && trigger.isConnected) {
              event.preventDefault()
              trigger.focus()
            }
          }}
        >
          <div aria-live="polite" className="sr-only">
            {announcement}
          </div>

          <DialogHeader>
            <DialogTitle>{t("translationProfile.dialog.title")}</DialogTitle>
            <DialogDescription>
              {t("translationProfile.dialog.description", {
                novel: novelTitle,
              })}
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <LoadingState
              stage="spinner"
              label={t("translationProfile.dialog.loading")}
            />
          ) : loadError ? (
            <ErrorState
              title={t("translationProfile.dialog.loadErrorTitle")}
              message={loadError}
              onRetry={() => setRetryCount((n) => n + 1)}
            />
          ) : (
            <form
              id={formId}
              onSubmit={(event) => {
                event.preventDefault()
                void handleSave()
              }}
              className="space-y-5"
            >
              {featureDisabled ? (
                <InlineAlert
                  variant="warning"
                  title={t("translationProfile.dialog.featureDisabledTitle")}
                  description={t(
                    "translationProfile.dialog.featureDisabledDesc"
                  )}
                />
              ) : null}

              {hasConflict409 ? (
                <InlineAlert
                  variant="warning"
                  title={t("translationProfile.dialog.conflictTitle")}
                  description={t("translationProfile.dialog.conflictDesc")}
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        loading={isReloading}
                        disabled={isOverwriting || isSaving}
                        onClick={() => {
                          if (isDirty) {
                            setReloadConfirmOpen(true)
                          } else {
                            void handleReloadLatest()
                          }
                        }}
                      >
                        <RefreshCwIcon
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        <span>
                          {t("translationProfile.dialog.conflictReloadButton")}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={isOverwriting}
                        disabled={isReloading || isSaving}
                        onClick={() => void handleOverwriteConflict()}
                      >
                        <span>
                          {t(
                            "translationProfile.dialog.conflictOverwriteButton"
                          )}
                        </span>
                      </Button>
                    </div>
                  }
                />
              ) : null}

              {submitError ? (
                <InlineAlert variant="error" description={submitError} />
              ) : null}

              {/* Quota & chapter char cost BEFORE clicking translate */}
              {showReaderTranslateSection && !featureDisabled ? (
                quota ? (
                  <section
                    aria-label={t("translationProfile.dialog.quotaHeading")}
                    className="space-y-2 rounded-lg border border-border bg-muted/40 p-3.5 text-sm"
                  >
                    <p className="font-semibold text-foreground">
                      {t("translationProfile.dialog.quotaHeading")}
                    </p>
                    <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <p className="tabular-nums">
                        {t("translationProfile.dialog.quotaCharsRemaining", {
                          remaining: formatNumber(charsRemaining),
                          limit: formatNumber(quota.charsLimit),
                        })}
                      </p>
                      <p className="tabular-nums">
                        {t("translationProfile.dialog.quotaChaptersRemaining", {
                          remaining: formatNumber(chaptersRemaining),
                          limit: formatNumber(quota.privateChaptersLimit),
                        })}
                      </p>
                    </div>
                    <p className="text-xs text-foreground">
                      {canResumeFree
                        ? t("translationProfile.dialog.quotaResumeFreeNote")
                        : t("translationProfile.dialog.quotaEstimatedCost", {
                            chars: formatNumber(chapterCharCount),
                          })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("translationProfile.dialog.quotaResetAt", {
                        time: formattedResetTime,
                      })}
                    </p>
                    {quotaExhausted ? (
                      <InlineAlert
                        variant="warning"
                        description={t(
                          "translationProfile.dialog.quotaInsufficientWarning",
                          { time: formattedResetTime }
                        )}
                      />
                    ) : null}
                  </section>
                ) : quotaError ? (
                  <InlineAlert
                    variant="info"
                    description={t("translationProfile.dialog.quotaErrorNote")}
                  />
                ) : null
              ) : null}

              {/* Locked while a request is in flight: the response replaces the draft. */}
              <fieldset
                disabled={isSaving || isOverwriting || isReloading || isDeleting}
                className="min-w-0 space-y-5"
              >
              {/* Toggles */}
              <div className="space-y-3 rounded-lg border border-border p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor={`${formId}-enabled`}
                      className="text-sm font-medium text-foreground"
                    >
                      {t("translationProfile.dialog.enabledLabel")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("translationProfile.dialog.enabledHint")}
                    </p>
                  </div>
                  <Switch
                    id={`${formId}-enabled`}
                    checked={draft.enabled}
                    onCheckedChange={(checked) => {
                      setDraft((prev) => ({ ...prev, enabled: checked }))
                      if (submitError) setSubmitError(null)
                    }}
                  />
                </div>

                <Separator />

                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor={`${formId}-shared-glossary`}
                      className="text-sm font-medium text-foreground"
                    >
                      {t("translationProfile.dialog.useSharedGlossaryLabel")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("translationProfile.dialog.useSharedGlossaryHint")}
                    </p>
                  </div>
                  <Switch
                    id={`${formId}-shared-glossary`}
                    checked={draft.useSharedGlossary}
                    onCheckedChange={(checked) => {
                      setDraft((prev) => ({
                        ...prev,
                        useSharedGlossary: checked,
                      }))
                      if (submitError) setSubmitError(null)
                    }}
                  />
                </div>
              </div>

              {/* Context field with always-visible Unicode character counter */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label
                    htmlFor={`${formId}-context`}
                    className="text-sm font-medium text-foreground"
                  >
                    {t("translationProfile.dialog.contextLabel")}
                  </Label>
                  <span
                    id={`${formId}-context-counter`}
                    aria-live="polite"
                    className={`text-xs tabular-nums ${
                      contextLength > MAX_TRANSLATION_PROFILE_CONTEXT
                        ? "font-medium text-destructive-text"
                        : "text-muted-foreground"
                    }`}
                  >
                    {t("translationProfile.dialog.contextCounter", {
                      count: formatNumber(contextLength),
                      max: formatNumber(MAX_TRANSLATION_PROFILE_CONTEXT),
                    })}
                  </span>
                </div>

                <Textarea
                  id={`${formId}-context`}
                  value={draft.context}
                  onChange={(event) => {
                    setDraft((prev) => ({
                      ...prev,
                      context: event.target.value,
                    }))
                    if (submitError) setSubmitError(null)
                  }}
                  placeholder={t(
                    "translationProfile.dialog.contextPlaceholder"
                  )}
                  rows={4}
                  aria-invalid={Boolean(contextError)}
                  aria-describedby={
                    [
                      `${formId}-context-hint`,
                      `${formId}-context-counter`,
                      contextError ? `${formId}-context-error` : undefined,
                    ]
                      .filter(Boolean)
                      .join(" ")
                  }
                />

                {contextError ? (
                  <p
                    id={`${formId}-context-error`}
                    role="alert"
                    className="text-xs font-medium text-destructive-text"
                  >
                    {contextError}
                  </p>
                ) : null}

                <p
                  id={`${formId}-context-hint`}
                  className="text-xs text-muted-foreground"
                >
                  {t("translationProfile.dialog.contextHint")}
                </p>
              </div>

              {/* Terms table */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("translationProfile.dialog.termsHeading", {
                        count: formatNumber(draft.terms.length),
                        max: formatNumber(MAX_TERMS_PER_NOVEL),
                      })}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {t("translationProfile.dialog.termsHint")}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={draft.terms.length >= MAX_TERMS_PER_NOVEL}
                    onClick={() => {
                      setDraft((prev) => ({
                        ...prev,
                        terms: [
                          ...prev.terms,
                          { key: makeTermKey(), source: "", target: "" },
                        ],
                      }))
                      if (submitError) setSubmitError(null)
                    }}
                  >
                    <PlusIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("translationProfile.dialog.addTermButton")}</span>
                  </Button>
                </div>

                {termsLimitExceeded ? (
                  <InlineAlert
                    variant="error"
                    description={t("translationProfile.dialog.termsMaxError", {
                      max: formatNumber(MAX_TERMS_PER_NOVEL),
                    })}
                  />
                ) : null}

                {draft.terms.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    {t("translationProfile.dialog.termsEmpty")}
                  </p>
                ) : (
                  <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                    {draft.terms.map((term, index) => {
                      const rowErrors = termValidationErrors.get(term.key)
                      const sourceField = `${term.key}:source`
                      const targetField = `${term.key}:target`
                      const rowError = {
                        source: touchedTermFields.has(sourceField)
                          ? rowErrors?.source
                          : undefined,
                        target: touchedTermFields.has(targetField)
                          ? rowErrors?.target
                          : undefined,
                      }
                      const sourceId = `${formId}-term-src-${term.key}`
                      const targetId = `${formId}-term-tgt-${term.key}`
                      const sourceErrId = `${sourceId}-err`
                      const targetErrId = `${targetId}-err`

                      return (
                        <div
                          key={term.key}
                          className="rounded-lg border border-border bg-card p-2.5"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
                            <div className="space-y-1">
                              <Label
                                htmlFor={sourceId}
                                className="text-xs font-medium text-muted-foreground"
                              >
                                {t("translationProfile.dialog.termSourceLabel")}
                              </Label>
                              <Input
                                id={sourceId}
                                value={term.source}
                                onBlur={(event) => {
                                  // Chỉ báo lỗi khi chuyển sang ô nhập khác: báo lúc bấm nút sẽ đẩy
                                  // nút xuống giữa lần bấm. Bấm Lưu vẫn kiểm tra mọi dòng.
                                  if (isTextField(event.relatedTarget)) {
                                    markTermFieldsTouched([sourceField])
                                  }
                                }}
                                onChange={(event) => {
                                  const val = event.target.value
                                  setDraft((prev) => ({
                                    ...prev,
                                    terms: prev.terms.map((item) =>
                                      item.key === term.key
                                        ? { ...item, source: val }
                                        : item
                                    ),
                                  }))
                                  if (submitError) setSubmitError(null)
                                }}
                                placeholder={t(
                                  "translationProfile.dialog.termSourcePlaceholder"
                                )}
                                aria-invalid={Boolean(rowError.source)}
                                aria-describedby={
                                  rowError.source ? sourceErrId : undefined
                                }
                              />
                              {rowError.source ? (
                                <p
                                  id={sourceErrId}
                                  role="alert"
                                  className="text-xs font-medium text-destructive-text"
                                >
                                  {rowError.source}
                                </p>
                              ) : null}
                            </div>

                            <div className="space-y-1">
                              <Label
                                htmlFor={targetId}
                                className="text-xs font-medium text-muted-foreground"
                              >
                                {t("translationProfile.dialog.termTargetLabel")}
                              </Label>
                              <Input
                                id={targetId}
                                value={term.target}
                                onBlur={(event) => {
                                  // Chỉ báo lỗi khi chuyển sang ô nhập khác: báo lúc bấm nút sẽ đẩy
                                  // nút xuống giữa lần bấm. Bấm Lưu vẫn kiểm tra mọi dòng.
                                  if (isTextField(event.relatedTarget)) {
                                    markTermFieldsTouched([targetField])
                                  }
                                }}
                                onChange={(event) => {
                                  const val = event.target.value
                                  setDraft((prev) => ({
                                    ...prev,
                                    terms: prev.terms.map((item) =>
                                      item.key === term.key
                                        ? { ...item, target: val }
                                        : item
                                    ),
                                  }))
                                  if (submitError) setSubmitError(null)
                                }}
                                placeholder={t(
                                  "translationProfile.dialog.termTargetPlaceholder"
                                )}
                                aria-invalid={Boolean(rowError.target)}
                                aria-describedby={
                                  rowError.target ? targetErrId : undefined
                                }
                              />
                              {rowError.target ? (
                                <p
                                  id={targetErrId}
                                  role="alert"
                                  className="text-xs font-medium text-destructive-text"
                                >
                                  {rowError.target}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex justify-end sm:pt-5">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="min-h-9 min-w-9 text-muted-foreground hover:text-destructive-text"
                                aria-label={t(
                                  "translationProfile.dialog.removeTermAria",
                                  { index: formatNumber(index + 1) }
                                )}
                                onClick={() => {
                                  setDraft((prev) => ({
                                    ...prev,
                                    terms: prev.terms.filter(
                                      (item) => item.key !== term.key
                                    ),
                                  }))
                                  if (submitError) setSubmitError(null)
                                }}
                              >
                                <Trash2Icon
                                  aria-hidden="true"
                                  className="size-4"
                                />
                              </Button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              </fieldset>

              <DialogFooter className="flex-wrap sm:justify-between">
                <div>
                  {savedSnapshot.version > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isSaving || isOverwriting || isDeleting}
                      onClick={() => setDeleteConfirmOpen(true)}
                      className="text-destructive-text hover:text-destructive-text"
                    >
                      <Trash2Icon aria-hidden="true" className="size-3.5" />
                      <span>
                        {t("translationProfile.dialog.deleteProfileButton")}
                      </span>
                    </Button>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSaving || isOverwriting || isDeleting}
                    onClick={requestClose}
                  >
                    {t("common.actions.cancel")}
                  </Button>

                  <Button
                    type="submit"
                    variant={
                      showReaderTranslateSection &&
                      !featureDisabled &&
                      draft.enabled
                        ? "outline"
                        : "primary"
                    }
                    loading={isSaving}
                    disabled={isOverwriting || isDeleting}
                  >
                    {t("translationProfile.dialog.saveButton")}
                  </Button>

                  {showReaderTranslateSection &&
                  !featureDisabled &&
                  draft.enabled ? (
                    <Button
                      type="button"
                      variant="primary"
                      loading={isSaving}
                      disabled={
                        isOverwriting || isDeleting || quotaExhausted
                      }
                      onClick={handleTranslateClick}
                    >
                      <LanguagesIcon aria-hidden="true" className="size-4" />
                      <span>{translateActionLabel}</span>
                    </Button>
                  ) : null}
                </div>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={open && unsavedConfirmOpen}
        onOpenChange={setUnsavedConfirmOpen}
        title={t("translationProfile.dialog.unsavedConfirmTitle")}
        description={t("translationProfile.dialog.unsavedConfirmDesc")}
        confirmLabel={t("translationProfile.dialog.unsavedConfirmDiscard")}
        cancelLabel={t("translationProfile.dialog.unsavedConfirmStay")}
        destructive
        onConfirm={closeDialogCleanly}
      />

      <ConfirmDialog
        open={open && reloadConfirmOpen}
        onOpenChange={setReloadConfirmOpen}
        title={t("translationProfile.dialog.conflictReloadConfirmTitle")}
        description={t("translationProfile.dialog.conflictReloadConfirmDesc")}
        confirmLabel={t(
          "translationProfile.dialog.conflictReloadConfirmButton"
        )}
        destructive
        loading={isReloading}
        onConfirm={handleReloadLatest}
      />

      <ConfirmDialog
        open={open && deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title={t("translationProfile.dialog.deleteConfirmTitle")}
        description={t("translationProfile.dialog.deleteConfirmDesc", {
          novel: novelTitle,
        })}
        confirmLabel={t("translationProfile.dialog.deleteConfirmButton")}
        destructive
        loading={isDeleting}
        onConfirm={handleDeleteProfile}
      />

      {chapterCharCount !== undefined ? (
        <ConfirmDialog
          open={open && retranslateConfirmOpen}
          onOpenChange={setRetranslateConfirmOpen}
          title={t("reader.variant.retranslatePrivateConfirmTitle")}
          description={t("reader.variant.retranslatePrivateConfirmDesc", {
            chars: formatNumber(chapterCharCount),
          })}
          confirmLabel={t("reader.variant.retranslatePrivateConfirmButton")}
          onConfirm={() => {
            closeDialogCleanly()
            onStartPrivateTranslation?.({ force: true })
          }}
        />
      ) : null}
    </>
  )
}
