"use client"

import * as React from "react"
import { create } from "zustand"

import { t } from "@/components/i18n/t"
import { loadTranslationContracts } from "@/features/reader/load-translation-contracts"
import {
  readPrivateVariantNovels,
  rememberPrivateVariant,
} from "@/features/reader/private-variant-preference"
import type { TranslationPhase } from "@/features/reader/use-translation-stream"
import type {
  PrivateTranslationState,
  TranslationQuota,
} from "@/lib/contracts/translation"
import type { TranslationProfile } from "@/lib/contracts/translation-profile"

export type TranslationVariant = "shared" | "private"

export interface PrivateChapterStreamState {
  chapterId: string | null
  loaded: boolean
  exists: boolean
  phase: TranslationPhase
  translationId: string | null
  title: string | null
  paragraphs: Record<string, string>
  draftTitle: string | null
  draftParagraphs: Record<string, string>
  isRetranslating: boolean
  totalParagraphs: number
  isStale: boolean
  isSourceOutdated: boolean
  serverStatus: "processing" | "done" | "failed" | null
  leaseActive: boolean
  expiresAt: string | null
  retryAfterSec: number | null
  retryable: boolean
  errorCode: string | null
  errorMessage: string | null
  announcement: string
  hasLiveProse: boolean
  completedRevision: number
}

export function createEmptyPrivateChapter(
  chapterId: string | null,
  totalParagraphs = 0
): PrivateChapterStreamState {
  return {
    chapterId,
    loaded: false,
    exists: false,
    phase: "idle",
    translationId: null,
    title: null,
    paragraphs: {},
    draftTitle: null,
    draftParagraphs: {},
    isRetranslating: false,
    totalParagraphs,
    isStale: false,
    isSourceOutdated: false,
    serverStatus: null,
    leaseActive: false,
    expiresAt: null,
    retryAfterSec: null,
    retryable: false,
    errorCode: null,
    errorMessage: null,
    announcement: "",
    hasLiveProse: false,
    completedRevision: 0,
  }
}

export interface PrivateTranslationStoreState {
  /** Tracks which authenticated user owns the in-memory data; resets on sign-out/switch. */
  ownerUserId: string | null
  /** True once quota reports privateTranslationEnabled === false. */
  featureDisabled: boolean
  quota: TranslationQuota | null
  quotaStale: boolean
  /** Cached in memory only after the user opens the profile dialog or saves a profile. */
  profilesByNovel: Record<string, TranslationProfile | null>
  /** Remembers ONLY the variant choice per novelId; mirrored to localStorage (IDs only, never prose). */
  preferredVariantByNovel: Record<string, TranslationVariant>
  currentNovelId: string | null
  activeVariant: TranslationVariant
  manualVariantChapterId: string | null
  variantAnnouncement: string
  profileDialogOpen: boolean
  /** Holds ONLY the currently viewed chapter's private translation in memory. */
  currentChapter: PrivateChapterStreamState

  reconcileUser: (userId: string | null) => void
  initChapter: (
    chapterId: string,
    novelId: string,
    totalParagraphs: number
  ) => void
  applyFetchedPrivateTranslation: (
    chapterId: string,
    novelId: string,
    data: PrivateTranslationState | null,
    allowAutoSelect: boolean
  ) => void
  setActiveVariant: (
    chapterId: string,
    novelId: string,
    variant: TranslationVariant,
    announcement?: string
  ) => void
  setProfile: (novelId: string, profile: TranslationProfile | null) => void
  setQuota: (quota: TranslationQuota) => void
  markQuotaStale: () => void
  clearPrivateTranslation: (chapterId: string) => void
  setProfileDialogOpen: (open: boolean) => void
  patchCurrentChapter: (
    chapterId: string,
    updater:
      | Partial<PrivateChapterStreamState>
      | ((prev: PrivateChapterStreamState) => Partial<PrivateChapterStreamState>)
  ) => void
}

/**
 * In-memory store for private translation state, profile cache, and quota. Prose is never persisted;
 * only the per-novel variant choice is mirrored to localStorage (see private-variant-preference.ts).
 */
export const usePrivateTranslationStore = create<PrivateTranslationStoreState>(
  (set, get) => ({
    ownerUserId: null,
    featureDisabled: false,
    quota: null,
    quotaStale: false,
    profilesByNovel: {},
    preferredVariantByNovel: {},
    currentNovelId: null,
    activeVariant: "shared",
    manualVariantChapterId: null,
    variantAnnouncement: "",
    profileDialogOpen: false,
    currentChapter: createEmptyPrivateChapter(null),

    reconcileUser: (userId) => {
      if (get().ownerUserId === userId) return
      set({
        ownerUserId: userId,
        featureDisabled: false,
        quota: null,
        quotaStale: false,
        profilesByNovel: {},
        preferredVariantByNovel: userId
          ? Object.fromEntries(
              readPrivateVariantNovels(userId).map((id) => [id, "private"] as const)
            )
          : {},
        activeVariant: "shared",
        manualVariantChapterId: null,
        variantAnnouncement: "",
        profileDialogOpen: false,
        currentChapter: createEmptyPrivateChapter(
          get().currentChapter.chapterId,
          get().currentChapter.totalParagraphs
        ),
      })
    },

    initChapter: (chapterId, novelId, totalParagraphs) => {
      const current = get()
      if (
        current.currentChapter.chapterId === chapterId &&
        current.currentNovelId === novelId
      ) {
        return
      }
      set({
        currentNovelId: novelId,
        activeVariant: "shared",
        manualVariantChapterId: null,
        variantAnnouncement: "",
        currentChapter: createEmptyPrivateChapter(chapterId, totalParagraphs),
      })
    },

    applyFetchedPrivateTranslation: (
      chapterId,
      novelId,
      data,
      allowAutoSelect
    ) => {
      set((state) => {
        if (state.currentChapter.chapterId !== chapterId) return state
        // Do not clobber an active local stream started before the initial GET settled.
        if (
          state.currentChapter.phase === "streaming" ||
          state.currentChapter.isRetranslating
        ) {
          return {
            currentChapter: {
              ...state.currentChapter,
              loaded: true,
            },
          }
        }

        if (!data) {
          return {
            activeVariant:
              state.activeVariant === "private" ? "shared" : state.activeVariant,
            currentChapter: {
              ...createEmptyPrivateChapter(
                chapterId,
                state.currentChapter.totalParagraphs
              ),
              loaded: true,
              exists: false,
            },
          }
        }

        const hasParagraphs = Object.keys(data.paragraphs).length > 0
        const phase: TranslationPhase =
          data.status === "done"
            ? "done"
            : data.status === "failed"
              ? "error"
              : data.leaseActive
                ? "busy"
                : "idle"

        const shouldAutoSelect =
          allowAutoSelect &&
          !state.featureDisabled &&
          state.preferredVariantByNovel[novelId] === "private" &&
          state.manualVariantChapterId !== chapterId &&
          hasParagraphs

        return {
          activeVariant: shouldAutoSelect ? "private" : state.activeVariant,
          variantAnnouncement: shouldAutoSelect
            ? t("reader.variant.announcePrivateAutoSelected")
            : state.variantAnnouncement,
          currentChapter: {
            ...state.currentChapter,
            chapterId,
            loaded: true,
            exists: true,
            phase,
            translationId: data.id,
            title: data.title,
            paragraphs: { ...data.paragraphs },
            draftTitle: null,
            draftParagraphs: {},
            isRetranslating: false,
            totalParagraphs: data.totalParagraphs,
            isStale: data.isStale,
            isSourceOutdated: data.isSourceOutdated,
            serverStatus: data.status,
            leaseActive: data.leaseActive,
            expiresAt: data.expiresAt,
            retryAfterSec: data.retryAfter,
            retryable: data.status === "failed",
            errorCode: null,
            errorMessage: null,
            hasLiveProse: hasParagraphs,
          },
        }
      })
    },

    setActiveVariant: (chapterId, novelId, variant, announcement) => {
      const userId = get().ownerUserId
      if (userId) rememberPrivateVariant(userId, novelId, variant === "private")
      set((state) => ({
        activeVariant: variant,
        manualVariantChapterId: chapterId,
        preferredVariantByNovel: {
          ...state.preferredVariantByNovel,
          [novelId]: variant,
        },
        variantAnnouncement:
          announcement !== undefined ? announcement : state.variantAnnouncement,
      }))
    },

    setProfile: (novelId, profile) => {
      set((state) => {
        const previous = state.profilesByNovel[novelId]
        const changed =
          previous !== undefined &&
          (previous?.version !== profile?.version ||
            previous?.enabled !== profile?.enabled ||
            previous?.useSharedGlossary !== profile?.useSharedGlossary)
        const shouldMarkStale =
          state.currentNovelId === novelId &&
          state.currentChapter.exists &&
          (changed || profile === null || !profile.enabled)

        return {
          profilesByNovel: {
            ...state.profilesByNovel,
            [novelId]: profile,
          },
          currentChapter: shouldMarkStale
            ? { ...state.currentChapter, isStale: true }
            : state.currentChapter,
        }
      })
    },

    setQuota: (quota) => {
      set((state) => ({
        quota,
        quotaStale: false,
        featureDisabled: !quota.privateTranslationEnabled,
        activeVariant:
          !quota.privateTranslationEnabled && state.activeVariant === "private"
            ? "shared"
            : state.activeVariant,
      }))
    },

    markQuotaStale: () => {
      set({ quotaStale: true })
    },

    clearPrivateTranslation: (chapterId) => {
      set((state) => {
        if (state.currentChapter.chapterId !== chapterId) return state
        return {
          activeVariant: "shared",
          currentChapter: {
            ...createEmptyPrivateChapter(
              chapterId,
              state.currentChapter.totalParagraphs
            ),
            loaded: true,
            exists: false,
          },
        }
      })
    },

    setProfileDialogOpen: (open) => {
      set({ profileDialogOpen: open })
    },

    patchCurrentChapter: (chapterId, updater) => {
      set((state) => {
        if (state.currentChapter.chapterId !== chapterId) return state
        const patch =
          typeof updater === "function"
            ? updater(state.currentChapter)
            : updater
        return {
          currentChapter: {
            ...state.currentChapter,
            ...patch,
          },
        }
      })
    },
  })
)

export interface UsePrivateTranslationSyncOptions {
  chapterId: string
  novelId: string
  sourceLang: "en" | "zh" | "vi"
  totalParagraphs: number
  sessionResolved: boolean
  isAuthenticated: boolean
  userId: string | null
  hasUserInteractedRef: React.RefObject<boolean>
  onAccountChanged?: () => void
}

/**
 * Fetches AT MOST ONE API call on chapter load for authenticated members on non-VI chapters:
 * GET /api/v1/me/private-translations/[chapterId].
 * Guests make zero requests. 404/403/429/network errors fail silently without disrupting reading.
 * Stale/in-flight requests are aborted on chapter change or account switch.
 */
export function usePrivateTranslationSync({
  chapterId,
  novelId,
  sourceLang,
  totalParagraphs,
  sessionResolved,
  isAuthenticated,
  userId,
  hasUserInteractedRef,
  onAccountChanged,
}: UsePrivateTranslationSyncOptions) {
  const prevUserIdRef = React.useRef<string | null | undefined>(undefined)
  const requestSeqRef = React.useRef(0)

  React.useEffect(() => {
    usePrivateTranslationStore
      .getState()
      .initChapter(chapterId, novelId, totalParagraphs)
  }, [chapterId, novelId, totalParagraphs])

  React.useEffect(() => {
    if (!sessionResolved) return
    const nextUserId = isAuthenticated ? userId : null
    if (
      prevUserIdRef.current !== undefined &&
      prevUserIdRef.current !== nextUserId
    ) {
      onAccountChanged?.()
    }
    prevUserIdRef.current = nextUserId
    usePrivateTranslationStore.getState().reconcileUser(nextUserId)
  }, [isAuthenticated, onAccountChanged, sessionResolved, userId])

  React.useEffect(() => {
    if (!sessionResolved || !isAuthenticated || !userId || sourceLang === "vi") {
      return
    }
    if (usePrivateTranslationStore.getState().featureDisabled) {
      return
    }

    const controller = new AbortController()
    const seq = ++requestSeqRef.current
    const expectedUserId = userId

    void (async () => {
      try {
        const response = await fetch(
          `/api/v1/me/private-translations/${encodeURIComponent(chapterId)}`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }
        )

        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        if (usePrivateTranslationStore.getState().ownerUserId !== expectedUserId) {
          return
        }

        if (response.status === 404) {
          usePrivateTranslationStore
            .getState()
            .applyFetchedPrivateTranslation(chapterId, novelId, null, false)
          return
        }

        if (!response.ok) {
          // 403 / 429 / 5xx: fail silently, keep reading shared translation.
          return
        }

        const raw: unknown = await response.json()
        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        if (usePrivateTranslationStore.getState().ownerUserId !== expectedUserId) {
          return
        }

        if (raw === null) {
          usePrivateTranslationStore
            .getState()
            .applyFetchedPrivateTranslation(chapterId, novelId, null, false)
          return
        }

        const { privateTranslationStateSchema } = await loadTranslationContracts()
        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        const currentStoreState = usePrivateTranslationStore.getState()
        if (
          currentStoreState.ownerUserId !== expectedUserId ||
          currentStoreState.currentChapter.chapterId !== chapterId
        ) {
          return
        }

        const parsed = privateTranslationStateSchema.safeParse(raw)
        if (!parsed.success) {
          return
        }

        currentStoreState.applyFetchedPrivateTranslation(
          chapterId,
          novelId,
          parsed.data,
          !hasUserInteractedRef.current
        )
      } catch {
        // Network or abort errors stay silent on initial chapter load.
      }
    })()

    return () => {
      controller.abort()
    }
  }, [
    chapterId,
    hasUserInteractedRef,
    isAuthenticated,
    novelId,
    sessionResolved,
    sourceLang,
    userId,
  ])
}

/**
 * Checks whether the current quota prevents starting a new/forced private translation
 * for a chapter of `charCount` characters. Resuming an unfinished private translation
 * does NOT deduct extra quota and is never blocked by this helper.
 */
export function isPrivateQuotaExhausted(
  quota: TranslationQuota | null,
  charCount: number
): boolean {
  if (!quota) return false
  if (!quota.privateTranslationEnabled) return true
  const charsRemaining = Math.max(0, quota.charsLimit - quota.charsUsed)
  const chaptersRemaining = Math.max(
    0,
    quota.privateChaptersLimit - quota.privateChaptersUsed
  )
  return chaptersRemaining <= 0 || charsRemaining < charCount
}
