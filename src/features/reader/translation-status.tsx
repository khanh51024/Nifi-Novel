"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import {
  BookOpenIcon,
  FlagIcon,
  LanguagesIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { ProgressBar } from "@/components/common/progress-bar"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatChapterHeading } from "@/features/reader/chapter-heading"
import { formatVietnamResetTime } from "@/features/reader/reader-api"
import { useChapterSession } from "@/features/reader/reader-session-store"
import { useReaderSettingsStore } from "@/features/reader/reader-settings-store"
import { TranslateButton } from "@/features/reader/translate-button"
import {
  isPrivateQuotaExhausted,
  usePrivateTranslationStore,
} from "@/features/reader/use-private-translation"
import {
  useReaderChapterData,
  useReaderTranslationActions,
  useTranslationStreamStore,
} from "@/features/reader/use-translation-stream"
import type { ChapterPayload } from "@/lib/contracts/catalog"

const TranslationProfileDialog = dynamic(
  () =>
    import("@/features/reader/translation-profile-dialog").then(
      (mod) => mod.TranslationProfileDialog
    ),
  { ssr: false }
)

const ConfirmDialog = dynamic(
  () =>
    import("@/components/common/confirm-dialog").then(
      (mod) => mod.ConfirmDialog
    ),
  { ssr: false }
)

export interface TranslationStatusProps {
  chapterId: string
  novelId: string
  novelSlug: string
  novelTitle: string
  chapterNumber: number
  chapterCharCount: number
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  totalParagraphs: number
  initialTranslation?: ChapterPayload["translation"]
}

/**
 * Displays the active translation badge (original / shared / private / bilingual),
 * variant switcher, profile dialog trigger, stale/outdated warnings, live streaming
 * progress, busy polling notice, §12.1 error banners, and re-translate / feedback triggers.
 */
export function TranslationStatus({
  chapterId,
  novelId,
  novelSlug,
  novelTitle,
  chapterNumber,
  chapterCharCount,
  sourceLang,
  totalParagraphs,
  initialTranslation: initialTranslationProp,
}: TranslationStatusProps) {
  const { isAuthenticated, canRetranslate } = useChapterSession(chapterId)
  const chapterData = useReaderChapterData()
  const actions = useReaderTranslationActions()
  const stream = useTranslationStreamStore()
  const displayLanguage = useReaderSettingsStore(
    (s) => s.settings.displayLanguage
  )
  const updateSettings = useReaderSettingsStore((s) => s.updateSettings)

  const privateChapter = usePrivateTranslationStore((s) => s.currentChapter)
  const activeVariant = usePrivateTranslationStore((s) => s.activeVariant)
  const featureDisabled = usePrivateTranslationStore((s) => s.featureDisabled)
  const quota = usePrivateTranslationStore((s) => s.quota)
  const cachedProfile = usePrivateTranslationStore(
    (s) => s.profilesByNovel[novelId]
  )
  const variantAnnouncement = usePrivateTranslationStore(
    (s) => s.variantAnnouncement
  )
  const setActiveVariant = usePrivateTranslationStore((s) => s.setActiveVariant)

  const [profileDialogMounted, setProfileDialogMounted] = React.useState(false)
  const [profileDialogOpen, setProfileDialogOpen] = React.useState(false)
  const [retranslatePrivateMounted, setRetranslatePrivateMounted] =
    React.useState(false)
  const [retranslatePrivateOpen, setRetranslatePrivateOpen] =
    React.useState(false)
  const [deletePrivateMounted, setDeletePrivateMounted] = React.useState(false)
  const [deletePrivateOpen, setDeletePrivateOpen] = React.useState(false)
  const [deletingPrivate, setDeletingPrivate] = React.useState(false)

  const profileTriggerRef = React.useRef<HTMLButtonElement>(null)
  const retranslatePrivateTriggerRef = React.useRef<HTMLButtonElement>(null)
  const deletePrivateTriggerRef = React.useRef<HTMLButtonElement>(null)

  const initialTranslation =
    initialTranslationProp !== undefined
      ? initialTranslationProp
      : chapterData.initialTranslation

  if (sourceLang === "vi") {
    return null
  }

  // Shared translation state
  const isStreamSynced = stream.chapterId === chapterId
  const sharedPhase = isStreamSynced
    ? stream.phase
    : initialTranslation?.status === "done"
      ? "done"
      : initialTranslation?.status === "failed"
        ? "error"
        : "idle"

  const sharedTranslationId = isStreamSynced
    ? stream.translationId
    : (initialTranslation?.id ?? null)

  const sharedParagraphs = isStreamSynced
    ? stream.paragraphs
    : (initialTranslation?.paragraphs ?? {})
  const sharedTranslatedCount = Object.keys(sharedParagraphs).length
  const sharedTargetTotal = Math.max(
    1,
    isStreamSynced
      ? stream.totalParagraphs || totalParagraphs
      : (initialTranslation?.totalParagraphs ?? totalParagraphs)
  )
  const sharedDraftCount = isStreamSynced
    ? Object.keys(stream.draftParagraphs).length
    : 0
  const sharedIsSourceOutdated = isStreamSynced
    ? stream.isSourceOutdated
    : initialTranslation
      ? initialTranslation.isSourceOutdated
      : false
  const sharedIsStale = isStreamSynced
    ? stream.isStale
    : initialTranslation
      ? initialTranslation.isStale
      : false
  const sharedIsRetranslating = isStreamSynced ? stream.isRetranslating : false
  const sharedRetryAfterSec = isStreamSynced ? stream.retryAfterSec : null
  const sharedRetryable = isStreamSynced
    ? stream.retryable
    : initialTranslation?.status === "failed"
  const sharedErrorCode = isStreamSynced ? stream.errorCode : null
  const sharedErrorMessage = isStreamSynced ? stream.errorMessage : null
  const sharedAnnouncement = isStreamSynced ? stream.announcement : ""

  const hasSharedTranslation =
    initialTranslation !== null ||
    sharedPhase === "streaming" ||
    sharedPhase === "busy" ||
    sharedPhase === "done" ||
    sharedTranslatedCount > 0

  // Private translation state
  const isPrivateSynced =
    isAuthenticated && !featureDisabled && privateChapter.chapterId === chapterId
  const hasPrivateTranslation =
    isPrivateSynced &&
    (privateChapter.exists ||
      privateChapter.phase === "streaming" ||
      privateChapter.phase === "busy" ||
      privateChapter.phase === "done" ||
      Object.keys(privateChapter.paragraphs).length > 0)
  const privateTranslatedCount = isPrivateSynced
    ? Object.keys(privateChapter.paragraphs).length
    : 0
  const privateDraftCount = isPrivateSynced
    ? Object.keys(privateChapter.draftParagraphs).length
    : 0
  const privateTargetTotal = Math.max(
    1,
    isPrivateSynced
      ? privateChapter.totalParagraphs || totalParagraphs
      : totalParagraphs
  )
  const isPrivateActiveStream =
    isPrivateSynced &&
    (privateChapter.phase === "streaming" || privateChapter.phase === "busy")
  const isPrivateResumable =
    hasPrivateTranslation &&
    !isPrivateActiveStream &&
    !privateChapter.isStale &&
    (privateChapter.serverStatus === "processing" ||
      privateChapter.serverStatus === "failed" ||
      (privateChapter.phase === "error" && privateTranslatedCount > 0))
  const isViewingPrivate = hasPrivateTranslation && activeVariant === "private"

  const profileEnabled = cachedProfile?.enabled === true
  const privateQuotaLocked =
    !isPrivateResumable && isPrivateQuotaExhausted(quota, chapterCharCount)

  const effectiveHasAnyTranslation = isViewingPrivate
    ? privateTranslatedCount > 0 || isPrivateActiveStream
    : hasSharedTranslation

  const effectiveDisplayLang = !effectiveHasAnyTranslation
    ? "original"
    : displayLanguage

  const currentViewLabel =
    effectiveDisplayLang === "original"
      ? t("reader.variant.original")
      : isViewingPrivate
        ? effectiveDisplayLang === "bilingual"
          ? t("reader.variant.bilingualPrivate")
          : t("reader.variant.private")
        : effectiveDisplayLang === "bilingual"
          ? t("reader.variant.bilingualShared")
          : t("reader.variant.shared")

  // The newest message wins: stream updates clear variantAnnouncement.
  const liveAnnouncement =
    variantAnnouncement ||
    (isViewingPrivate ? privateChapter.announcement : sharedAnnouncement)

  const handleOpenProfileDialog = () => {
    React.startTransition(() => {
      setProfileDialogMounted(true)
      setProfileDialogOpen(true)
    })
  }

  const handleSelectOriginal = () => {
    updateSettings({ displayLanguage: "original" })
    usePrivateTranslationStore.setState({
      variantAnnouncement: t("reader.variant.announceVariantChanged", {
        label: t("reader.variant.original"),
      }),
    })
  }

  const handleSelectShared = () => {
    setActiveVariant(
      chapterId,
      novelId,
      "shared",
      t("reader.variant.announceVariantChanged", {
        label: t("reader.variant.shared"),
      })
    )
    if (displayLanguage === "original") {
      updateSettings({ displayLanguage: "translation" })
    }
  }

  const handleSelectPrivate = () => {
    if (!hasPrivateTranslation || featureDisabled) return
    setActiveVariant(
      chapterId,
      novelId,
      "private",
      t("reader.variant.announceVariantChanged", {
        label: t("reader.variant.private"),
      })
    )
    if (displayLanguage === "original") {
      updateSettings({ displayLanguage: "translation" })
    }
  }

  const handleTriggerPrivateTranslate = (options: { force: boolean }) => {
    if (featureDisabled || !isAuthenticated) return
    if (!options.force && !isPrivateResumable && privateQuotaLocked) return
    if (options.force && privateQuotaLocked) return
    if (displayLanguage === "original") {
      updateSettings({ displayLanguage: "translation" })
    }
    actions.startPrivateTranslation({
      translationId: options.force
        ? privateChapter.translationId
        : isPrivateResumable
          ? privateChapter.translationId
          : null,
      force: options.force,
    })
  }

  const profileButton = isAuthenticated ? (
    <Button
      ref={profileTriggerRef}
      type="button"
      size="sm"
      variant="outline"
      onClick={handleOpenProfileDialog}
      className="min-h-9 border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
    >
      <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
      <span>{t("reader.variant.profileButton")}</span>
    </Button>
  ) : null

  const privateActionButton =
    isAuthenticated && !featureDisabled && !isPrivateActiveStream ? (
      isPrivateResumable ? (
        <Button
          type="button"
          size="sm"
          variant="primary"
          className="min-h-9"
          onClick={() => handleTriggerPrivateTranslate({ force: false })}
        >
          <LanguagesIcon aria-hidden="true" className="size-3.5" />
          <span>{t("reader.variant.continuePrivateAction")}</span>
        </Button>
      ) : hasPrivateTranslation ? (
        <Button
          ref={retranslatePrivateTriggerRef}
          type="button"
          size="sm"
          variant="outline"
          disabled={privateQuotaLocked}
          onClick={() => {
            React.startTransition(() => {
              setRetranslatePrivateMounted(true)
              setRetranslatePrivateOpen(true)
            })
          }}
          className="min-h-9 border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
        >
          <RefreshCwIcon aria-hidden="true" className="size-3.5" />
          <span>{t("reader.variant.retranslatePrivateAction")}</span>
        </Button>
      ) : profileEnabled ? (
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={privateQuotaLocked}
          className="min-h-9"
          onClick={() => handleTriggerPrivateTranslate({ force: false })}
        >
          <LanguagesIcon aria-hidden="true" className="size-3.5" />
          <span>{t("reader.variant.translatePrivateAction")}</span>
        </Button>
      ) : null
    ) : null

  const showVariantSwitcher = hasSharedTranslation || hasPrivateTranslation

  return (
    <div className="space-y-3">
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Top status bar: viewing badge + variant switcher + profile/private triggers */}
      {showVariantSwitcher ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {!isViewingPrivate && hasSharedTranslation ? (
              <Badge variant="secondary" className="gap-1.5">
                <SparklesIcon aria-hidden="true" className="size-3.5" />
                <span>{t("reader.aiTranslationBadge")}</span>
              </Badge>
            ) : null}

            <Badge
              variant={isViewingPrivate ? "default" : "outline"}
              className="gap-1.5"
              data-active-variant={
                effectiveDisplayLang === "original" ? "original" : activeVariant
              }
            >
              <span>
                {t("reader.variant.viewingLabel", { label: currentViewLabel })}
              </span>
            </Badge>

            <div
              role="group"
              aria-label={t("reader.variant.switcherAria")}
              className="inline-flex flex-wrap items-center gap-1"
            >
              <Button
                type="button"
                size="sm"
                variant={
                  effectiveDisplayLang === "original" ? "secondary" : "outline"
                }
                aria-pressed={effectiveDisplayLang === "original"}
                onClick={handleSelectOriginal}
                className="min-h-9 border-[var(--reader-border)]"
              >
                {t("reader.variant.original")}
              </Button>

              <Button
                type="button"
                size="sm"
                variant={
                  effectiveDisplayLang !== "original" &&
                  activeVariant === "shared"
                    ? "secondary"
                    : "outline"
                }
                aria-pressed={
                  effectiveDisplayLang !== "original" &&
                  activeVariant === "shared"
                }
                onClick={handleSelectShared}
                className="min-h-9 border-[var(--reader-border)]"
              >
                {t("reader.variant.shared")}
              </Button>

              {hasPrivateTranslation && !featureDisabled ? (
                <Button
                  type="button"
                  size="sm"
                  variant={
                    effectiveDisplayLang !== "original" &&
                    activeVariant === "private"
                      ? "secondary"
                      : "outline"
                  }
                  aria-pressed={
                    effectiveDisplayLang !== "original" &&
                    activeVariant === "private"
                  }
                  onClick={handleSelectPrivate}
                  className="min-h-9 border-[var(--reader-border)]"
                >
                  {t("reader.variant.private")}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {profileButton}
            {privateActionButton}

            {isViewingPrivate && !isPrivateActiveStream ? (
              <Button
                ref={deletePrivateTriggerRef}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  React.startTransition(() => {
                    setDeletePrivateMounted(true)
                    setDeletePrivateOpen(true)
                  })
                }}
                className="min-h-9 border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
              >
                <Trash2Icon aria-hidden="true" className="size-3.5" />
                <span>{t("reader.variant.privateDeleteAction")}</span>
              </Button>
            ) : null}

            {!isViewingPrivate &&
            sharedTranslationId &&
            sharedTranslatedCount > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => actions.openFeedbackDialog()}
                className="min-h-9 border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
              >
                <FlagIcon aria-hidden="true" className="size-3.5" />
                <span>{t("reader.feedback.triggerButton")}</span>
              </Button>
            ) : null}

            {!isViewingPrivate &&
            hasSharedTranslation &&
            canRetranslate &&
            sharedPhase !== "streaming" &&
            sharedPhase !== "busy" ? (
              <TranslateButton
                mode="retranslate"
                novelSlug={novelSlug}
                chapterNumber={chapterNumber}
                onConfirmRetranslate={() =>
                  actions.startTranslation({
                    translationId: null,
                    force: true,
                  })
                }
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Quota locked warning for private translation */}
      {isAuthenticated &&
      !featureDisabled &&
      privateQuotaLocked &&
      quota &&
      (profileEnabled || hasPrivateTranslation) ? (
        <InlineAlert
          variant="warning"
          description={t("reader.variant.privateQuotaLocked", {
            chars: formatNumber(chapterCharCount),
            time: formatVietnamResetTime(quota.resetsAt),
          })}
        />
      ) : null}

      {/* Private view alerts */}
      {isViewingPrivate ? (
        <>
          <p className="text-xs text-[var(--reader-muted-fg)]">
            {t("reader.variant.offlineSharedOnlyNote")}
          </p>

          {privateChapter.isSourceOutdated ? (
            <InlineAlert
              variant="warning"
              title={t("reader.variant.privateOutdatedTitle")}
              description={t("reader.variant.privateOutdatedDesc")}
            />
          ) : privateChapter.isStale ? (
            <InlineAlert
              variant="warning"
              title={t("reader.variant.privateStaleTitle")}
              description={t("reader.variant.privateStaleDesc")}
            />
          ) : null}

          {privateChapter.phase === "streaming" ? (
            <InlineAlert
              variant="info"
              title={t("reader.variant.privateStreamingTitle")}
              description={
                <div className="space-y-2">
                  {privateChapter.isRetranslating ? (
                    <p>
                      {t("reader.translate.retranslatingBanner", {
                        done: formatNumber(privateDraftCount),
                        total: formatNumber(privateTargetTotal),
                      })}
                    </p>
                  ) : null}
                  <ProgressBar
                    value={
                      privateChapter.isRetranslating
                        ? privateDraftCount
                        : privateTranslatedCount
                    }
                    max={privateTargetTotal}
                    label={t("reader.translate.streamingProgress", {
                      done: formatNumber(
                        privateChapter.isRetranslating
                          ? privateDraftCount
                          : privateTranslatedCount
                      ),
                      total: formatNumber(privateTargetTotal),
                    })}
                  />
                </div>
              }
            />
          ) : null}

          {privateChapter.phase === "busy" ? (
            <InlineAlert
              variant="info"
              title={t("reader.translate.busyTitle")}
              description={t("reader.translate.busyDesc", {
                seconds: formatNumber(privateChapter.retryAfterSec ?? 3),
              })}
            />
          ) : null}

          {privateChapter.phase === "idle" &&
          privateChapter.serverStatus === "processing" ? (
            <InlineAlert
              variant="info"
              title={t("reader.variant.privateProcessingTitle")}
              description={t("reader.variant.privateProcessingDesc", {
                done: formatNumber(privateTranslatedCount),
                total: formatNumber(privateTargetTotal),
              })}
            />
          ) : null}

          {privateChapter.phase === "error" ||
          (privateChapter.phase === "done" &&
            privateChapter.errorMessage !== null) ? (
            <InlineAlert
              variant={
                privateChapter.errorCode === "QUOTA_EXCEEDED" ||
                privateChapter.errorCode === "FORBIDDEN" ||
                privateTranslatedCount > 0
                  ? "warning"
                  : "error"
              }
              title={
                privateChapter.phase === "error" && privateTranslatedCount > 0
                  ? t("reader.variant.privateProcessingTitle")
                  : undefined
              }
              description={
                privateChapter.errorMessage ??
                (privateTranslatedCount > 0
                  ? t("reader.variant.privateProcessingDesc", {
                      done: formatNumber(privateTranslatedCount),
                      total: formatNumber(privateTargetTotal),
                    })
                  : t("reader.failedTranslationDesc"))
              }
              action={
                privateChapter.phase === "error" &&
                privateChapter.retryable &&
                !featureDisabled ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={
                      !isPrivateResumable && privateQuotaLocked
                    }
                    onClick={() =>
                      handleTriggerPrivateTranslate({ force: false })
                    }
                  >
                    <LanguagesIcon aria-hidden="true" className="size-3.5" />
                    <span>
                      {isPrivateResumable
                        ? t("reader.variant.continuePrivateAction")
                        : t("reader.variant.translatePrivateAction")}
                    </span>
                  </Button>
                ) : undefined
              }
            />
          ) : null}
        </>
      ) : !hasSharedTranslation ? (
        /* Shared view when no shared translation exists yet */
        <>
          <InlineAlert
            variant="info"
            title={t("reader.noTranslationTitle")}
            description={
              isAuthenticated
                ? t("reader.noTranslationDesc")
                : t("reader.translate.guestHint")
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                <TranslateButton
                  mode={isAuthenticated ? "start" : "guest"}
                  novelSlug={novelSlug}
                  chapterNumber={chapterNumber}
                  onStart={() =>
                    actions.startTranslation({
                      translationId: null,
                      force: false,
                    })
                  }
                />
                {!showVariantSwitcher ? profileButton : null}
                {!showVariantSwitcher ? privateActionButton : null}
              </div>
            }
          />

          {sharedErrorMessage ? (
            <InlineAlert
              variant={
                sharedErrorCode === "QUOTA_EXCEEDED" ||
                sharedErrorCode === "FORBIDDEN"
                  ? "warning"
                  : "error"
              }
              description={sharedErrorMessage}
              action={
                sharedRetryable && isAuthenticated ? (
                  <TranslateButton
                    mode="start"
                    novelSlug={novelSlug}
                    chapterNumber={chapterNumber}
                    onStart={() =>
                      actions.startTranslation({
                        translationId: null,
                        force: false,
                      })
                    }
                  />
                ) : undefined
              }
            />
          ) : null}
        </>
      ) : (
        /* Shared view when shared translation exists */
        <>
          {sharedIsSourceOutdated ? (
            <InlineAlert
              variant="warning"
              title={t("reader.supersededTitle")}
              description={t("reader.supersededDesc")}
            />
          ) : sharedIsStale ? (
            <InlineAlert
              variant="warning"
              title={t("reader.staleGlossaryTitle")}
              description={t("reader.staleGlossaryDesc")}
            />
          ) : null}

          {sharedPhase === "streaming" ? (
            <InlineAlert
              variant="info"
              title={t("reader.translate.streamingTitle")}
              description={
                <div className="space-y-2">
                  {sharedIsRetranslating ? (
                    <p>
                      {t("reader.translate.retranslatingBanner", {
                        done: formatNumber(sharedDraftCount),
                        total: formatNumber(sharedTargetTotal),
                      })}
                    </p>
                  ) : null}
                  <ProgressBar
                    value={
                      sharedIsRetranslating
                        ? sharedDraftCount
                        : sharedTranslatedCount
                    }
                    max={sharedTargetTotal}
                    label={t("reader.translate.streamingProgress", {
                      done: formatNumber(
                        sharedIsRetranslating
                          ? sharedDraftCount
                          : sharedTranslatedCount
                      ),
                      total: formatNumber(sharedTargetTotal),
                    })}
                  />
                </div>
              }
            />
          ) : null}

          {sharedPhase === "busy" ? (
            <InlineAlert
              variant="info"
              title={t("reader.translate.busyTitle")}
              description={t("reader.translate.busyDesc", {
                seconds: formatNumber(sharedRetryAfterSec ?? 3),
              })}
            />
          ) : null}

          {sharedPhase === "idle" &&
          initialTranslation?.status === "processing" ? (
            <InlineAlert
              variant="info"
              title={t("reader.processingTitle")}
              description={t("reader.processingDesc", {
                done: formatNumber(sharedTranslatedCount),
                total: formatNumber(sharedTargetTotal),
              })}
              action={
                <TranslateButton
                  mode={isAuthenticated ? "continue" : "guest"}
                  novelSlug={novelSlug}
                  chapterNumber={chapterNumber}
                  onStart={() =>
                    actions.startTranslation({
                      translationId: sharedTranslationId,
                      force: false,
                    })
                  }
                />
              }
            />
          ) : null}

          {sharedPhase === "error" ||
          (sharedPhase === "done" && sharedErrorMessage !== null) ? (
            <InlineAlert
              variant={
                sharedErrorCode === "QUOTA_EXCEEDED" ||
                sharedErrorCode === "FORBIDDEN" ||
                sharedTranslatedCount > 0
                  ? "warning"
                  : "error"
              }
              title={
                sharedPhase === "error" && sharedTranslatedCount > 0
                  ? t("reader.processingTitle")
                  : undefined
              }
              description={
                sharedErrorMessage ??
                (sharedTranslatedCount > 0
                  ? t("reader.processingDesc", {
                      done: formatNumber(sharedTranslatedCount),
                      total: formatNumber(sharedTargetTotal),
                    })
                  : t("reader.failedTranslationDesc"))
              }
              action={
                sharedPhase === "error" && sharedRetryable ? (
                  <TranslateButton
                    mode={
                      !isAuthenticated
                        ? "guest"
                        : sharedTranslatedCount > 0
                          ? "continue"
                          : "start"
                    }
                    novelSlug={novelSlug}
                    chapterNumber={chapterNumber}
                    onStart={() =>
                      actions.startTranslation({
                        translationId:
                          sharedTranslatedCount > 0
                            ? sharedTranslationId
                            : null,
                        force: false,
                      })
                    }
                  />
                ) : undefined
              }
            />
          ) : null}
        </>
      )}

      {/* Dynamically loaded dialogs — zero bytes in initial reader chunk until clicked */}
      {profileDialogMounted ? (
        <TranslationProfileDialog
          open={profileDialogOpen}
          onOpenChange={setProfileDialogOpen}
          novelId={novelId}
          novelTitle={novelTitle}
          chapterCharCount={chapterCharCount}
          isPrivateResumable={isPrivateResumable}
          hasExistingPrivateTranslation={hasPrivateTranslation}
          onStartPrivateTranslation={handleTriggerPrivateTranslate}
          returnFocusToRef={profileTriggerRef}
        />
      ) : null}

      {retranslatePrivateMounted ? (
        <ConfirmDialog
          open={retranslatePrivateOpen}
          onOpenChange={setRetranslatePrivateOpen}
          title={t("reader.variant.retranslatePrivateConfirmTitle")}
          description={t("reader.variant.retranslatePrivateConfirmDesc", {
            chars: formatNumber(chapterCharCount),
          })}
          confirmLabel={t("reader.variant.retranslatePrivateConfirmButton")}
          returnFocusToRef={retranslatePrivateTriggerRef}
          onConfirm={() => {
            setRetranslatePrivateOpen(false)
            handleTriggerPrivateTranslate({ force: true })
          }}
        />
      ) : null}

      {deletePrivateMounted ? (
        <ConfirmDialog
          open={deletePrivateOpen}
          onOpenChange={(next) => {
            if (!deletingPrivate) setDeletePrivateOpen(next)
          }}
          destructive
          title={t("reader.variant.privateDeleteConfirmTitle")}
          description={t("reader.variant.privateDeleteConfirmDesc")}
          confirmLabel={t("reader.variant.privateDeleteConfirmButton")}
          loading={deletingPrivate}
          returnFocusToRef={deletePrivateTriggerRef}
          onConfirm={async () => {
            setDeletingPrivate(true)
            const ok = await actions.deletePrivateTranslation()
            setDeletingPrivate(false)
            if (ok) {
              setDeletePrivateOpen(false)
            }
          }}
        />
      ) : null}
    </div>
  )
}

export interface ChapterHeadingSlotProps {
  chapterId: string
  chapterNumber: number
  chapterLabel: string | null
  originalHeading: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  children: React.ReactNode
}

/**
 * Keeps server-rendered heading untouched when viewing default shared translation;
 * smoothly updates when a streamed shared title or active private translation title exists.
 */
export function ChapterHeadingSlot({
  chapterId,
  chapterNumber,
  chapterLabel,
  originalHeading,
  sourceLang,
  children,
}: ChapterHeadingSlotProps) {
  const streamChapterId = useTranslationStreamStore((s) => s.chapterId)
  const hasLiveProse = useTranslationStreamStore((s) => s.hasLiveProse)
  const liveTitle = useTranslationStreamStore((s) => s.title)

  const activeVariant = usePrivateTranslationStore((s) => s.activeVariant)
  const featureDisabled = usePrivateTranslationStore((s) => s.featureDisabled)
  const privateChapterId = usePrivateTranslationStore(
    (s) => s.currentChapter.chapterId
  )
  const privateExists = usePrivateTranslationStore(
    (s) => s.currentChapter.exists
  )
  const privateTitle = usePrivateTranslationStore((s) => s.currentChapter.title)

  if (sourceLang === "vi") {
    return <>{children}</>
  }

  const usePrivateTitle =
    !featureDisabled &&
    activeVariant === "private" &&
    privateChapterId === chapterId &&
    privateExists
  const activeTitle = usePrivateTitle
    ? privateTitle
    : streamChapterId === chapterId && hasLiveProse
      ? liveTitle
      : null

  if (!activeTitle?.trim()) {
    return <>{children}</>
  }

  const translatedHeading = formatChapterHeading({
    number: chapterNumber,
    label: chapterLabel,
    title: activeTitle,
  })
  const hasDistinct = translatedHeading !== originalHeading

  if (!hasDistinct) {
    return <span lang="vi">{translatedHeading}</span>
  }

  return (
    <>
      <span data-reader-part="original" lang={sourceLang} className="block">
        {originalHeading}
      </span>
      <span data-reader-part="translation" lang="vi" className="block">
        {translatedHeading}
      </span>
    </>
  )
}

export interface ChapterProseSlotProps {
  chapterId: string
  sourceLang: ChapterPayload["novel"]["sourceLang"]
}

interface ReaderParagraphGroupProps {
  index: number
  original: string
  translated: string | undefined
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  isStreaming: boolean
}

const ReaderParagraphGroup = React.memo(function ReaderParagraphGroup({
  index,
  original,
  translated,
  sourceLang,
  isStreaming,
}: ReaderParagraphGroupProps) {
  const hasTranslatedParagraph =
    typeof translated === "string" && translated.length > 0

  return (
    <div className="reader-paragraph-group">
      <p
        data-paragraph-index={index}
        data-reader-part="original"
        data-fallback-original={!hasTranslatedParagraph ? "true" : undefined}
        lang={sourceLang}
        className="reader-paragraph"
      >
        {original}
      </p>
      {hasTranslatedParagraph ? (
        <p
          data-paragraph-index={index}
          data-reader-part="translation"
          lang="vi"
          className="reader-paragraph"
        >
          {translated}
        </p>
      ) : isStreaming ? (
        <div
          aria-hidden="true"
          data-reader-part="translation-placeholder"
          className="reader-translation-placeholder mt-1.5 h-5 w-4/5 rounded bg-current/10 motion-safe:animate-pulse"
        />
      ) : null}
    </div>
  )
})

/**
 * Renders chapter paragraphs from ReaderChapterDataContext (single RSC copy on ReaderShell)
 * for SSR and initial hydration, and switches seamlessly to frame-batched live prose
 * (shared or private) without remounting existing paragraph nodes.
 */
export const ChapterProseSlot = React.memo(function ChapterProseSlot({
  chapterId,
  sourceLang,
}: ChapterProseSlotProps) {
  const { originalParagraphs, initialTranslation } = useReaderChapterData()
  const streamChapterId = useTranslationStreamStore((s) => s.chapterId)
  const hasLiveProse = useTranslationStreamStore((s) => s.hasLiveProse)
  const streamParagraphs = useTranslationStreamStore((s) => s.paragraphs)
  const phase = useTranslationStreamStore((s) => s.phase)

  const activeVariant = usePrivateTranslationStore((s) => s.activeVariant)
  const featureDisabled = usePrivateTranslationStore((s) => s.featureDisabled)
  const privateChapter = usePrivateTranslationStore((s) => s.currentChapter)

  if (originalParagraphs.length === 0) {
    return (
      <EmptyState
        icon={<BookOpenIcon className="size-5" />}
        title={t("reader.emptyChapterTitle")}
        description={t("reader.emptyChapterDesc")}
      />
    )
  }

  const isViewingPrivate =
    sourceLang !== "vi" &&
    !featureDisabled &&
    activeVariant === "private" &&
    privateChapter.chapterId === chapterId &&
    (privateChapter.exists ||
      privateChapter.phase === "streaming" ||
      privateChapter.phase === "busy")

  const isLiveForChapter =
    sourceLang !== "vi" && streamChapterId === chapterId && hasLiveProse

  const activeTranslatedParagraphs =
    sourceLang === "vi"
      ? null
      : isViewingPrivate
        ? privateChapter.paragraphs
        : isLiveForChapter
          ? streamParagraphs
          : (initialTranslation?.paragraphs ?? null)

  const isStreaming = isViewingPrivate
    ? privateChapter.phase === "streaming" || privateChapter.phase === "busy"
    : isLiveForChapter && (phase === "streaming" || phase === "busy")

  return (
    <div className="reader-prose">
      {originalParagraphs.map((paragraph, index) => (
        <ReaderParagraphGroup
          key={index}
          index={index}
          original={paragraph}
          translated={activeTranslatedParagraphs?.[String(index)]}
          sourceLang={sourceLang}
          isStreaming={isStreaming}
        />
      ))}
    </div>
  )
})
