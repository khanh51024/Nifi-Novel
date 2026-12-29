"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"

import { notify } from "@/components/common/notify"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { t } from "@/components/i18n/t"
import type { OfflineChapterTranslation } from "@/features/offline/offline-db"
import { formatChapterHeading } from "@/features/reader/chapter-heading"
import {
  ChapterInlineNav,
  ChapterNavBar,
} from "@/features/reader/chapter-nav"
import { parseReaderProblem } from "@/features/reader/reader-api"
import { ReaderInlineScript } from "@/features/reader/reader-inline-script"
import { useChapterSession } from "@/features/reader/reader-session-store"
import {
  applyReaderSettingsToElement,
  useReaderSettingsStore,
} from "@/features/reader/reader-settings-store"
import { ReaderToolbar } from "@/features/reader/reader-toolbar"
import {
  usePrivateTranslationStore,
  usePrivateTranslationSync,
} from "@/features/reader/use-private-translation"
import { useReadingProgress } from "@/features/reader/use-reading-progress"
import {
  ReaderChapterDataContext,
  ReaderTranslationContext,
  usePrivateTranslationStream,
  useTranslationStream,
} from "@/features/reader/use-translation-stream"
import type { TtsLang, TtsParagraphInput } from "@/features/tts/index"
import { useTtsStore } from "@/features/tts/tts-store"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import "@/features/reader/reader.css"

const DisplaySettingsPanel = dynamic(
  () =>
    import("@/features/reader/display-settings-panel").then(
      (mod) => mod.DisplaySettingsPanel
    ),
  { ssr: false }
)

const TtsPlayer = dynamic(
  () => import("@/features/tts/tts-player").then((mod) => mod.TtsPlayer),
  { ssr: false }
)

const BookmarkDialog = dynamic(
  () =>
    import("@/features/reader/bookmark-dialog").then(
      (mod) => mod.BookmarkDialog
    ),
  { ssr: false }
)

const ParagraphFeedbackDialog = dynamic(
  () =>
    import("@/features/reader/paragraph-feedback-dialog").then(
      (mod) => mod.ParagraphFeedbackDialog
    ),
  { ssr: false }
)

function extractChapterTtsSource(
  container: HTMLElement | null,
  effectiveDisplayLang: "translation" | "original" | "bilingual",
  sourceLang: TtsLang
): {
  paragraphs: TtsParagraphInput[]
  defaultLang: TtsLang
  activePart: "original" | "translation"
} {
  if (!container) {
    return {
      paragraphs: [],
      defaultLang: effectiveDisplayLang === "original" ? sourceLang : "vi",
      activePart: effectiveDisplayLang === "original" ? "original" : "translation",
    }
  }

  const activePart: "original" | "translation" =
    effectiveDisplayLang === "original" ? "original" : "translation"
  const defaultLang: TtsLang = activePart === "original" ? sourceLang : "vi"

  const nodes = container.querySelectorAll<HTMLElement>(
    `[data-paragraph-index][data-reader-part="${activePart}"]`
  )
  const paragraphs: TtsParagraphInput[] = []
  for (const node of nodes) {
    const rawIdx = node.getAttribute("data-paragraph-index")
    const index = rawIdx === null ? NaN : Number(rawIdx)
    if (!Number.isInteger(index) || index < 0) continue
    const text = node.textContent ?? ""
    if (!text.trim()) continue
    paragraphs.push({ index, text, lang: defaultLang })
  }
  paragraphs.sort((a, b) => a.index - b.index)

  return { paragraphs, defaultLang, activePart }
}

const prefetchedNextChapters = new Set<string>()

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

const emptySubscribe = () => () => {}

function createHydrationStore() {
  let ready = false
  const listeners = new Set<() => void>()
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => ready,
    getServerSnapshot: () => false,
    setReady: (next: boolean) => {
      if (ready === next) return
      ready = next
      for (const listener of listeners) {
        listener()
      }
    },
  }
}

function checkWebSpeechSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.speechSynthesis?.getVoices === "function" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="slider"]'
    )
  ) {
    return true
  }
  return false
}

export interface ReaderShellProps {
  novel: ChapterPayload["novel"]
  chapter: Pick<
    ChapterPayload["chapter"],
    "id" | "number" | "title" | "label"
  > & {
    paragraphCount: number
    paragraphs: string[]
  }
  chapterHeading: string
  hasTranslation: boolean
  initialTranslation: ChapterPayload["translation"]
  prevNumber: number | null
  nextNumber: number | null
  children: React.ReactNode
}

export function ReaderShell({
  novel,
  chapter,
  chapterHeading,
  hasTranslation,
  initialTranslation,
  prevNumber,
  nextNumber,
  children,
}: ReaderShellProps) {
  const router = useRouter()
  const rootRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const ttsButtonRef = React.useRef<HTMLButtonElement>(null)
  const settingsTriggerRef = React.useRef<HTMLElement | null>(null)
  const bookmarkTriggerRef = React.useRef<HTMLElement | null>(null)
  const feedbackTriggerRef = React.useRef<HTMLElement | null>(null)

  const settings = useReaderSettingsStore((state) => state.settings)
  const keyboardShortcutsEnabled = useReaderSettingsStore(
    (state) => state.keyboardShortcutsEnabled
  )
  const localEditVersion = useReaderSettingsStore(
    (state) => state.localEditVersion
  )
  const markHydrated = useReaderSettingsStore((state) => state.markHydrated)

  const ttsOpen = useTtsStore((state) => state.isOpen)
  const ttsActiveChapterId = useTtsStore((state) => state.activeChapterId)
  const ttsStatus = useTtsStore((state) => state.status)

  const {
    resolved: sessionResolved,
    isAuthenticated,
    userId,
    bookmarks,
  } = useChapterSession(chapter.id)

  const userInteractedRef = React.useRef(false)
  React.useEffect(() => {
    userInteractedRef.current = false
    const markInteracted = () => {
      userInteractedRef.current = true
    }
    // Không dùng "scroll": trình duyệt tự khôi phục vị trí khi tải lại trang cũng phát sự kiện này.
    window.addEventListener("wheel", markInteracted, {
      passive: true,
      once: true,
    })
    window.addEventListener("touchmove", markInteracted, {
      passive: true,
      once: true,
    })
    window.addEventListener("pointerdown", markInteracted, {
      passive: true,
      once: true,
    })
    window.addEventListener("keydown", markInteracted, {
      passive: true,
      once: true,
    })
    return () => {
      window.removeEventListener("wheel", markInteracted)
      window.removeEventListener("touchmove", markInteracted)
      window.removeEventListener("pointerdown", markInteracted)
      window.removeEventListener("keydown", markInteracted)
    }
  }, [chapter.id])

  const {
    state: translationState,
    startTranslation,
    cancelTranslation,
  } = useTranslationStream({
    chapterId: chapter.id,
    totalParagraphs: chapter.paragraphCount,
    initialTranslation,
  })

  const {
    state: privateState,
    startPrivateTranslation,
    cancelPrivateTranslation,
    deletePrivateTranslation,
  } = usePrivateTranslationStream({
    chapterId: chapter.id,
    novelId: novel.id,
  })

  usePrivateTranslationSync({
    chapterId: chapter.id,
    novelId: novel.id,
    sourceLang: novel.sourceLang,
    totalParagraphs: chapter.paragraphCount,
    sessionResolved,
    isAuthenticated,
    userId,
    hasUserInteractedRef: userInteractedRef,
    onAccountChanged: cancelPrivateTranslation,
  })

  const activeVariant = usePrivateTranslationStore((s) => s.activeVariant)
  const featureDisabled = usePrivateTranslationStore((s) => s.featureDisabled)
  const profileDialogOpen = usePrivateTranslationStore(
    (s) => s.profileDialogOpen
  )

  const isStreamSynced = translationState.chapterId === chapter.id
  const activeTranslationId = isStreamSynced
    ? translationState.translationId
    : (initialTranslation?.id ?? null)
  const activeTranslatedParagraphs = isStreamSynced
    ? translationState.paragraphs
    : (initialTranslation?.paragraphs ?? {})
  const liveTranslatedCount = Object.keys(activeTranslatedParagraphs).length

  const isViewingPrivate =
    novel.sourceLang !== "vi" &&
    !featureDisabled &&
    activeVariant === "private" &&
    privateState.chapterId === chapter.id &&
    (privateState.exists ||
      privateState.phase === "streaming" ||
      privateState.phase === "busy")
  const privateTranslatedCount =
    privateState.chapterId === chapter.id
      ? Object.keys(privateState.paragraphs).length
      : 0

  const effectiveHasTranslation =
    novel.sourceLang !== "vi" &&
    (isViewingPrivate
      ? privateTranslatedCount > 0 ||
        privateState.phase === "streaming" ||
        privateState.phase === "busy"
      : hasTranslation || liveTranslatedCount > 0)
  const isActivelyTranslating = isViewingPrivate
    ? privateState.phase === "streaming" || privateState.phase === "busy"
    : isStreamSynced &&
      (translationState.phase === "streaming" ||
        translationState.phase === "busy")
  const proseRevision =
    (isStreamSynced && translationState.hasLiveProse ? 1 : 0) +
    (isStreamSynced ? translationState.completedRevision : 0) * 2 +
    (isViewingPrivate ? 1000 : 0) +
    (privateState.chapterId === chapter.id && privateState.hasLiveProse
      ? 10
      : 0) +
    (privateState.chapterId === chapter.id
      ? privateState.completedRevision
      : 0) *
      20
  const effectiveChapterHeading =
    isViewingPrivate && privateState.title?.trim()
      ? formatChapterHeading({
          number: chapter.number,
          label: chapter.label,
          title: privateState.title,
        })
      : isStreamSynced &&
          translationState.hasLiveProse &&
          translationState.title?.trim()
        ? formatChapterHeading({
            number: chapter.number,
            label: chapter.label,
            title: translationState.title,
          })
        : chapterHeading

  const [barsVisible, setBarsVisible] = React.useState(true)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [settingsMounted, setSettingsMounted] = React.useState(false)
  const [bookmarkOpen, setBookmarkOpen] = React.useState(false)
  const [bookmarkMounted, setBookmarkMounted] = React.useState(false)
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  const [feedbackMounted, setFeedbackMounted] = React.useState(false)
  const [feedbackParagraphIndex, setFeedbackParagraphIndex] = React.useState(0)
  const [hydrationStore] = React.useState(createHydrationStore)
  const isHydrated = React.useSyncExternalStore(
    hydrationStore.subscribe,
    hydrationStore.getSnapshot,
    hydrationStore.getServerSnapshot
  )
  const ttsSupported = React.useSyncExternalStore(
    emptySubscribe,
    checkWebSpeechSupported,
    () => false
  )
  const [ttsMounted, setTtsMounted] = React.useState(false)
  const [selectedParagraphIndex, setSelectedParagraphIndex] = React.useState<
    number | null
  >(null)
  const [bookmarkExcerpt, setBookmarkExcerpt] = React.useState("")

  const lastScrollYRef = React.useRef(0)
  const lastSyncedEditVersionRef = React.useRef(localEditVersion)

  const isTtsActiveHere = ttsOpen && ttsActiveChapterId === chapter.id

  // Close transient overlays & stop active TTS when Next.js <Activity> hides this route on navigation.
  useIsomorphicLayoutEffect(() => {
    return () => {
      setSettingsOpen(false)
      setBookmarkOpen(false)
      setFeedbackOpen(false)
      useTtsStore.getState().deactivateChapter(chapter.id)
    }
  }, [chapter.id])

  // Rehydrate settings synchronously before paint on client navigations & keep #reader-root synced.
  useIsomorphicLayoutEffect(() => {
    useReaderSettingsStore.persist.rehydrate()
    markHydrated()
    const current = useReaderSettingsStore.getState().settings
    applyReaderSettingsToElement(rootRef.current, current, {
      isVietnameseSource: novel.sourceLang === "vi",
      hasTranslation: effectiveHasTranslation,
    })
  }, [effectiveHasTranslation, markHydrated, novel.sourceLang])

  React.useEffect(() => {
    applyReaderSettingsToElement(rootRef.current, settings, {
      isVietnameseSource: novel.sourceLang === "vi",
      hasTranslation: effectiveHasTranslation,
    })
  }, [effectiveHasTranslation, novel.sourceLang, settings])

  const { activeParagraphIndex, percent, resumedStatus } = useReadingProgress({
    novel,
    chapter,
    totalParagraphs: chapter.paragraphCount,
    containerRef: contentRef,
    displayLanguage: settings.displayLanguage,
    contentRevision: proseRevision,
  })

  // Auto-hide toolbars on scroll down; reveal on scroll up / near top / near bottom.
  React.useEffect(() => {
    lastScrollYRef.current = window.scrollY
    const handleScroll = () => {
      const y = window.scrollY
      const delta = y - lastScrollYRef.current
      if (y <= 64) {
        setBarsVisible(true)
      } else if (
        delta > 18 &&
        !settingsOpen &&
        !bookmarkOpen &&
        !feedbackOpen &&
        !profileDialogOpen
      ) {
        setBarsVisible(false)
      } else if (delta < -14) {
        setBarsVisible(true)
      }
      lastScrollYRef.current = y
    }

    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [bookmarkOpen, feedbackOpen, profileDialogOpen, settingsOpen])

  // Sync authenticated member reader settings with 1s debounce on user edits only.
  React.useEffect(() => {
    if (!isAuthenticated) {
      lastSyncedEditVersionRef.current = localEditVersion
      return
    }
    if (localEditVersion === lastSyncedEditVersionRef.current) return

    const timer = window.setTimeout(() => {
      lastSyncedEditVersionRef.current = localEditVersion
      void (async () => {
        try {
          const response = await fetch("/api/v1/me/settings", {
            method: "PUT",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ reader: settings }),
          })

          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("reader.settingsSaveError")
            )
            notify.fromProblem(problem)
          }
        } catch {
          notify.fromProblem({ code: "NETWORK" })
        }
      })()
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [isAuthenticated, localEditVersion, settings])

  // Keep screen awake when user opts into "always".
  React.useEffect(() => {
    if (
      settings.keepAwake !== "always" ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator)
    ) {
      return
    }

    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = async () => {
      try {
        if (document.visibilityState !== "visible") return
        sentinel = await navigator.wakeLock.request("screen")
        if (cancelled) {
          await sentinel.release()
        }
      } catch {
        // Wake lock is best-effort and may be rejected by browser policies.
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquire()
      }
    }

    void acquire()
    document.addEventListener("visibilitychange", handleVisibility)

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", handleVisibility)
      if (sentinel) {
        void sentinel.release().catch(() => {})
      }
    }
  }, [settings.keepAwake])

  // Highlight bookmarked & selected paragraphs on DOM without re-rendering prose on selection changes.
  React.useEffect(() => {
    const container = contentRef.current
    if (!container) return

    const bookmarkedSet = new Set(
      bookmarks.map((item) => item.paragraphIndex)
    )
    const nodes = container.querySelectorAll<HTMLElement>(
      "[data-paragraph-index]"
    )
    for (const node of nodes) {
      const index = Number(node.getAttribute("data-paragraph-index"))
      if (bookmarkedSet.has(index)) {
        node.setAttribute("data-bookmarked", "true")
      } else {
        node.removeAttribute("data-bookmarked")
      }

      if (
        bookmarkOpen &&
        selectedParagraphIndex !== null &&
        index === selectedParagraphIndex
      ) {
        node.setAttribute("data-selected-paragraph", "true")
      } else {
        node.removeAttribute("data-selected-paragraph")
      }
    }
  }, [
    bookmarkOpen,
    bookmarks,
    liveTranslatedCount,
    proseRevision,
    selectedParagraphIndex,
  ])

  const getParagraphText = React.useCallback(
    (index: number): string => {
      const container = contentRef.current
      if (!container) return effectiveChapterHeading
      const nodes = container.querySelectorAll<HTMLElement>(
        `[data-paragraph-index="${index}"]`
      )
      for (const node of nodes) {
        if (window.getComputedStyle(node).display !== "none") {
          return node.textContent?.trim() || effectiveChapterHeading
        }
      }
      return nodes[0]?.textContent?.trim() || effectiveChapterHeading
    },
    [effectiveChapterHeading]
  )

  const openBookmarkForParagraph = React.useCallback(
    (index: number) => {
      bookmarkTriggerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      const clamped = Math.max(
        0,
        Math.min(Math.max(0, chapter.paragraphCount - 1), index)
      )
      setSelectedParagraphIndex(clamped)
      setBookmarkExcerpt(getParagraphText(clamped))
      setBarsVisible(true)
      React.startTransition(() => {
        setBookmarkMounted(true)
        setBookmarkOpen(true)
      })
    },
    [chapter.paragraphCount, getParagraphText]
  )

  const openFeedbackDialog = React.useCallback(
    (paragraphIndex?: number) => {
      feedbackTriggerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      const candidate =
        paragraphIndex ?? selectedParagraphIndex ?? activeParagraphIndex
      const clamped = Math.max(
        0,
        Math.min(Math.max(0, chapter.paragraphCount - 1), candidate)
      )
      setFeedbackParagraphIndex(clamped)
      setBarsVisible(true)
      React.startTransition(() => {
        setFeedbackMounted(true)
        setFeedbackOpen(true)
      })
    },
    [activeParagraphIndex, chapter.paragraphCount, selectedParagraphIndex]
  )

  // Prefetch next chapter route once at >= 80% progress (never calls translation).
  // Skip when TTS is active on this chapter so TtsPlayer's own 80% prefetch runs once without duplication.
  React.useEffect(() => {
    if (nextNumber === null || percent < 0.8 || isTtsActiveHere) return
    const key = `${novel.slug}:${nextNumber}`
    if (prefetchedNextChapters.has(key)) return
    if (prefetchedNextChapters.size >= 50) {
      prefetchedNextChapters.clear()
    }
    prefetchedNextChapters.add(key)
    router.prefetch(`/truyen/${novel.slug}/chuong-${nextNumber}`, {
      kind: "full",
    })
  }, [isTtsActiveHere, nextNumber, novel.slug, percent, router])

  // Reader keyboard shortcuts (F08): ArrowLeft, ArrowRight, B. Never capture Space.
  React.useEffect(() => {
    if (!keyboardShortcutsEnabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return
      }
      if (settingsOpen || bookmarkOpen || feedbackOpen || profileDialogOpen) return
      if (document.querySelector('[role="dialog"]')) return
      if (isEditableElement(event.target)) return

      if (event.key === "ArrowLeft" && prevNumber !== null) {
        event.preventDefault()
        router.push(`/truyen/${novel.slug}/chuong-${prevNumber}`)
        return
      }
      if (event.key === "ArrowRight" && nextNumber !== null) {
        event.preventDefault()
        router.push(`/truyen/${novel.slug}/chuong-${nextNumber}`)
        return
      }
      if (!event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault()
        openBookmarkForParagraph(selectedParagraphIndex ?? activeParagraphIndex)
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [
    activeParagraphIndex,
    bookmarkOpen,
    feedbackOpen,
    keyboardShortcutsEnabled,
    nextNumber,
    novel.slug,
    openBookmarkForParagraph,
    prevNumber,
    profileDialogOpen,
    router,
    selectedParagraphIndex,
    settingsOpen,
  ])

  // Signal hydration only after shortcut listeners are active; resets when Next.js <Activity> hides the route.
  React.useEffect(() => {
    hydrationStore.setReady(true)
    return () => {
      hydrationStore.setReady(false)
    }
  }, [hydrationStore])

  const effectiveDisplayLang =
    novel.sourceLang === "vi" || !effectiveHasTranslation
      ? "original"
      : settings.displayLanguage

  const activeTranslatedCount = isViewingPrivate
    ? privateTranslatedCount
    : liveTranslatedCount
  const hasUntranslatedParagraphs =
    !effectiveHasTranslation || activeTranslatedCount < chapter.paragraphCount
  const isShowingCjk =
    novel.sourceLang === "zh" &&
    (effectiveDisplayLang !== "translation" ||
      hasUntranslatedParagraphs ||
      feedbackOpen)
  useCjkFonts(isShowingCjk)

  // Handle auto-next chapter continuation when navigated from the previous chapter.
  React.useEffect(() => {
    if (!ttsSupported) return
    const store = useTtsStore.getState()
    if (!store.hasPendingAutoStart(novel.slug, chapter.number)) return

    const source = extractChapterTtsSource(
      contentRef.current,
      effectiveDisplayLang,
      novel.sourceLang
    )
    store.openForChapter({
      chapterId: chapter.id,
      paragraphs: source.paragraphs,
      defaultLang: source.defaultLang,
      activePart: source.activePart,
      startParagraphIndex: 0,
      startedFromAutoNext: true,
    })
    React.startTransition(() => {
      setTtsMounted(true)
    })

    // Defer clearing pendingAutoStart past React StrictMode's mount/cleanup/remount cycle
    // so the simulated unmount cleanup does not wipe the handoff before the real mount.
    const clearTimer = window.setTimeout(() => {
      useTtsStore.getState().clearPendingAutoStart(novel.slug, chapter.number)
    }, 0)

    return () => {
      window.clearTimeout(clearTimer)
    }
  }, [
    chapter.id,
    chapter.number,
    effectiveDisplayLang,
    novel.slug,
    novel.sourceLang,
    ttsSupported,
  ])

  // Keep active TTS queue aligned if reader switches between original/translation/bilingual or receives live prose.
  React.useEffect(() => {
    if (!isTtsActiveHere) return
    const source = extractChapterTtsSource(
      contentRef.current,
      effectiveDisplayLang,
      novel.sourceLang
    )
    useTtsStore
      .getState()
      .setSource(source.paragraphs, source.defaultLang, source.activePart)
  }, [effectiveDisplayLang, isTtsActiveHere, novel.sourceLang, proseRevision])

  const handleToggleTts = React.useCallback(() => {
    if (!ttsSupported) return
    const store = useTtsStore.getState()
    if (store.isOpen && store.activeChapterId === chapter.id) {
      store.closePlayer()
      setBarsVisible(true)
      return
    }

    const source = extractChapterTtsSource(
      contentRef.current,
      effectiveDisplayLang,
      novel.sourceLang
    )
    store.openForChapter({
      chapterId: chapter.id,
      paragraphs: source.paragraphs,
      defaultLang: source.defaultLang,
      activePart: source.activePart,
      startParagraphIndex: activeParagraphIndex,
      startedFromAutoNext: false,
    })
    React.startTransition(() => {
      setTtsMounted(true)
    })
  }, [
    activeParagraphIndex,
    chapter.id,
    effectiveDisplayLang,
    novel.sourceLang,
    ttsSupported,
  ])

  const handleReturnFocusToTtsButton = React.useCallback(() => {
    setBarsVisible(true)
    window.requestAnimationFrame(() => {
      ttsButtonRef.current?.focus()
    })
  }, [])

  const handleContentTap = (event: React.MouseEvent<HTMLDivElement>) => {
    const selection = window.getSelection()?.toString() ?? ""
    if (selection.length > 0) return

    const target = event.target as HTMLElement | null
    if (target?.closest("a, button, input, textarea, select, [role='button']")) {
      return
    }

    const paragraphNode = target?.closest<HTMLElement>("[data-paragraph-index]")
    if (paragraphNode) {
      const idx = Number(paragraphNode.getAttribute("data-paragraph-index"))
      if (Number.isInteger(idx) && idx >= 0) {
        if (isTtsActiveHere && ttsStatus === "playing") {
          useTtsStore.getState().jumpToParagraph(idx, true)
          return
        }
        setSelectedParagraphIndex(idx)
      }
    }

    setBarsVisible((prev) => !prev)
  }

  const isActiveParagraphBookmarked = bookmarks.some(
    (item) =>
      item.paragraphIndex === (selectedParagraphIndex ?? activeParagraphIndex)
  )

  const chapterDataValue = React.useMemo(
    () => ({
      originalParagraphs: chapter.paragraphs,
      initialTranslation,
    }),
    [chapter.paragraphs, initialTranslation]
  )

  const translationActions = React.useMemo(
    () => ({
      startTranslation,
      cancelTranslation,
      startPrivateTranslation,
      cancelPrivateTranslation,
      deletePrivateTranslation,
      openFeedbackDialog,
    }),
    [
      cancelPrivateTranslation,
      cancelTranslation,
      deletePrivateTranslation,
      openFeedbackDialog,
      startPrivateTranslation,
      startTranslation,
    ]
  )

  const canReportFeedback =
    !isViewingPrivate &&
    novel.sourceLang !== "vi" &&
    activeTranslationId !== null &&
    liveTranslatedCount > 0

  // Only completed canonical translations may be saved offline; in-progress/partial saves original only.
  const completedOfflineTranslation = React.useMemo<OfflineChapterTranslation | null>(() => {
    if (novel.sourceLang === "vi") return null
    if (isStreamSynced) {
      if (
        translationState.phase === "done" &&
        translationState.translationId &&
        !translationState.isRetranslating
      ) {
        return {
          id: translationState.translationId,
          title: translationState.title,
          paragraphs: translationState.paragraphs,
        }
      }
      return null
    }
    if (initialTranslation?.status === "done") {
      return {
        id: initialTranslation.id,
        title: initialTranslation.title,
        paragraphs: initialTranslation.paragraphs,
      }
    }
    return null
  }, [
    initialTranslation,
    isStreamSynced,
    novel.sourceLang,
    translationState.isRetranslating,
    translationState.paragraphs,
    translationState.phase,
    translationState.title,
    translationState.translationId,
  ])

  const offlineSaveTarget =
    !novel.isMature && chapter.paragraphs.length > 0
      ? {
          novel,
          chapter: {
            id: chapter.id,
            number: chapter.number,
            title: chapter.title,
            label: chapter.label,
            paragraphs: chapter.paragraphs,
          },
          completedTranslation: completedOfflineTranslation,
        }
      : undefined

  return (
    <ReaderChapterDataContext.Provider value={chapterDataValue}>
      <ReaderTranslationContext.Provider value={translationActions}>
      <div
        ref={rootRef}
        data-reader-root="true"
        data-hydrated={isHydrated ? "true" : "false"}
        data-source-lang={novel.sourceLang}
        data-has-translation={effectiveHasTranslation ? "true" : "false"}
        data-translating={isActivelyTranslating ? "true" : "false"}
        data-reader-theme={settings.theme}
        data-reader-font={settings.fontFamily}
        data-content-width={settings.contentWidth}
        data-text-align={settings.textAlign}
        data-indent={settings.indentFirstLine ? "true" : "false"}
        data-display-lang={effectiveDisplayLang}
        suppressHydrationWarning
        className="flex min-h-[calc(100vh-3.5rem)] w-full max-w-full min-w-0 flex-col overflow-x-clip pb-16"
      >
        <ReaderInlineScript />

        <ReaderToolbar
          novelSlug={novel.slug}
          novelTitle={novel.title}
          chapterLabel={effectiveChapterHeading}
          percent={percent}
          barsVisible={barsVisible}
          isActiveParagraphBookmarked={isActiveParagraphBookmarked}
          canReportFeedback={canReportFeedback}
          offlineSaveTarget={offlineSaveTarget}
          onRevealBars={() => setBarsVisible(true)}
          onOpenSettings={() => {
            settingsTriggerRef.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null
            setBarsVisible(true)
            React.startTransition(() => {
              setSettingsMounted(true)
              setSettingsOpen(true)
            })
          }}
          onOpenBookmark={() =>
            openBookmarkForParagraph(
              selectedParagraphIndex ?? activeParagraphIndex
            )
          }
          onOpenFeedback={() => openFeedbackDialog()}
        />

        <div aria-live="polite" className="sr-only">
          {resumedStatus ?? ""}
        </div>

        <div
          ref={contentRef}
          onClick={handleContentTap}
          className="flex-1"
        >
          {children}
        </div>

        <ChapterInlineNav
          novelSlug={novel.slug}
          prevNumber={prevNumber}
          nextNumber={nextNumber}
        />

        <ChapterNavBar
          novelSlug={novel.slug}
          prevNumber={prevNumber}
          nextNumber={nextNumber}
          barsVisible={barsVisible}
          isActiveParagraphBookmarked={isActiveParagraphBookmarked}
          ttsSupported={ttsSupported}
          isTtsActive={isTtsActiveHere}
          ttsButtonRef={ttsButtonRef}
          onRevealBars={() => setBarsVisible(true)}
          onOpenBookmark={() =>
            openBookmarkForParagraph(
              selectedParagraphIndex ?? activeParagraphIndex
            )
          }
          onToggleTts={handleToggleTts}
        />

        {ttsMounted ? (
          <TtsPlayer
            novel={novel}
            chapterId={chapter.id}
            chapterHeading={effectiveChapterHeading}
            prevNumber={prevNumber}
            nextNumber={nextNumber}
            contentRef={contentRef}
            keepAwake={settings.keepAwake}
            onReturnFocus={handleReturnFocusToTtsButton}
          />
        ) : null}

        {settingsMounted ? (
          <DisplaySettingsPanel
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            sourceLang={novel.sourceLang}
            hasTranslation={effectiveHasTranslation}
            returnFocusToRef={settingsTriggerRef}
          />
        ) : null}

        {bookmarkMounted ? (
          <BookmarkDialog
            open={bookmarkOpen}
            onOpenChange={setBookmarkOpen}
            novelId={novel.id}
            novelSlug={novel.slug}
            novelTitle={novel.title}
            chapterId={chapter.id}
            chapterNumber={chapter.number}
            chapterTitle={chapter.title}
            paragraphIndex={selectedParagraphIndex ?? activeParagraphIndex}
            excerpt={bookmarkExcerpt}
            returnFocusToRef={bookmarkTriggerRef}
          />
        ) : null}

        {feedbackMounted ? (
          <ParagraphFeedbackDialog
            open={feedbackOpen}
            onOpenChange={setFeedbackOpen}
            novelSlug={novel.slug}
            sourceLang={novel.sourceLang}
            chapterId={chapter.id}
            chapterNumber={chapter.number}
            translationId={activeTranslationId}
            paragraphIndex={feedbackParagraphIndex}
            totalParagraphs={chapter.paragraphCount}
            onChangeParagraphIndex={setFeedbackParagraphIndex}
            getOriginalParagraph={(idx) => chapter.paragraphs[idx] ?? ""}
            getTranslatedParagraph={(idx) =>
              activeTranslatedParagraphs[String(idx)] ?? null
            }
            returnFocusToRef={feedbackTriggerRef}
          />
        ) : null}
      </div>
      </ReaderTranslationContext.Provider>
    </ReaderChapterDataContext.Provider>
  )
}
