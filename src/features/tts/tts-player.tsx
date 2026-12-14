"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ClockIcon,
  PauseIcon,
  PlayIcon,
  Settings2Icon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { parseReaderProblem } from "@/features/reader/reader-api"
import { useChapterSession } from "@/features/reader/reader-session-store"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import type { ReaderSettings } from "@/lib/contracts/library"
import type { TtsLang, VoiceInfo } from "./tts-engine"
import {
  applyTtsHighlight,
  clearTtsHighlights,
  scrollParagraphIntoViewIfNeeded,
} from "./tts-highlighter"
import { useTtsStore } from "./tts-store"
import { useMediaSession } from "./use-media-session"
import { useWakeLock } from "./use-wake-lock"
import { VoicePicker } from "./voice-picker"
import {
  type SleepMinutes,
  useVoiceSettingsStore,
} from "./voice-settings-store"
import {
  isSynthesisCurrentlyActive,
  selectPreferredVoice,
  WebSpeechEngine,
} from "./web-speech-engine"
import "./tts.css"

const SLEEP_OPTIONS: readonly SleepMinutes[] = [0, 15, 30, 45, 60]
const AUTO_NEXT_WATCHDOG_MS = 2000
const PREFETCH_THRESHOLD = 0.8

function isEditableOrControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (
    target.closest(
      'input, textarea, select, button, a[href], [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="slider"], [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="menuitem"]'
    )
  ) {
    return true
  }
  return false
}

function formatCountdown(remainingSec: number): string {
  const safe = Math.max(0, Math.floor(remainingSec))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

export interface TtsPlayerProps {
  novel: ChapterPayload["novel"]
  chapterId: string
  chapterHeading: string
  prevNumber: number | null
  nextNumber: number | null
  contentRef: React.RefObject<HTMLElement | null>
  keepAwake: ReaderSettings["keepAwake"]
  onReturnFocus: () => void
}

export function TtsPlayer({
  novel,
  chapterId,
  chapterHeading,
  nextNumber,
  contentRef,
  keepAwake,
  onReturnFocus,
}: TtsPlayerProps) {
  const router = useRouter()
  const { isAuthenticated, userId } = useChapterSession(chapterId)

  const isOpen = useTtsStore((state) => state.isOpen)
  const activeChapterId = useTtsStore((state) => state.activeChapterId)
  const activePart = useTtsStore((state) => state.activePart)
  const status = useTtsStore((state) => state.status)
  const startedFromAutoNext = useTtsStore((state) => state.startedFromAutoNext)
  const playbackSeq = useTtsStore((state) => state.playbackSeq)
  const queueRevision = useTtsStore((state) => state.queueRevision)
  const currentSentence = useTtsStore((state) => state.currentSentence)
  const wordBoundary = useTtsStore((state) => state.wordBoundary)
  const sleepDeadlineMs = useTtsStore((state) => state.sleepDeadlineMs)

  const setStatus = useTtsStore((state) => state.setStatus)
  const playFromCurrent = useTtsStore((state) => state.playFromCurrent)
  const pausePlayback = useTtsStore((state) => state.pausePlayback)
  const stepNext = useTtsStore((state) => state.stepNext)
  const stepPrev = useTtsStore((state) => state.stepPrev)
  const closePlayer = useTtsStore((state) => state.closePlayer)
  const setWordBoundary = useTtsStore((state) => state.setWordBoundary)
  const setSleepDeadlineMs = useTtsStore((state) => state.setSleepDeadlineMs)
  const scheduleAutoNext = useTtsStore((state) => state.scheduleAutoNext)

  const voiceSettings = useVoiceSettingsStore((state) => state.settings)
  const localEditVersion = useVoiceSettingsStore(
    (state) => state.localEditVersion
  )
  const serverSyncedForUser = useVoiceSettingsStore(
    (state) => state.serverSyncedForUser
  )
  const updateSettings = useVoiceSettingsStore((state) => state.updateSettings)
  const syncFromServerOnce = useVoiceSettingsStore(
    (state) => state.syncFromServerOnce
  )
  const markHydrated = useVoiceSettingsStore((state) => state.markHydrated)

  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [isMobile, setIsMobile] = React.useState(false)
  const [voices, setVoices] = React.useState<VoiceInfo[]>([])
  const [voicesLoaded, setVoicesLoaded] = React.useState(false)
  const [fetchedForUser, setFetchedForUser] = React.useState<string | null>(null)
  const [announcement, setAnnouncement] = React.useState("")
  const [noTranslationNextPrompt, setNoTranslationNextPrompt] = React.useState<{
    nextNumber: number
  } | null>(null)
  const [sleepTick, setSleepTick] = React.useState<{
    deadlineMs: number
    remainingSec: number
  } | null>(null)
  const [startedSentenceKey, setStartedSentenceKey] = React.useState<string | null>(
    null
  )

  const engineRef = React.useRef<WebSpeechEngine | null>(null)
  const runTokenRef = React.useRef(0)
  const lastSyncedEditRef = React.useRef(localEditVersion)
  const prefetchedNextRef = React.useRef<{
    chapterNumber: number
    payload: ChapterPayload | null
  } | null>(null)
  const prefetchAttemptedRef = React.useRef<number | null>(null)
  const wasPlayingWhileHiddenRef = React.useRef(false)
  const hasScrolledToCurrentRef = React.useRef<string>("")

  const getEngine = React.useCallback((): WebSpeechEngine | null => {
    if (engineRef.current === null && typeof window !== "undefined") {
      engineRef.current = new WebSpeechEngine()
    }
    return engineRef.current
  }, [])

  const voiceSettingsReady =
    !isAuthenticated ||
    !userId ||
    serverSyncedForUser === userId ||
    fetchedForUser === userId

  // Responsive Sheet side (bottom mobile, right desktop per §6.7.2).
  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)")
    const sync = () => setIsMobile(media.matches)
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [])

  // Rehydrate guest localStorage + fetch member voice settings on first open.
  React.useEffect(() => {
    useVoiceSettingsStore.persist.rehydrate()
    markHydrated()

    if (!isAuthenticated || !userId || serverSyncedForUser === userId) {
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const response = await fetch("/api/v1/me/settings", {
          credentials: "same-origin",
        })
        if (!response.ok || cancelled) return
        const data = (await response.json()) as { voice?: unknown }
        if (!cancelled && data && "voice" in data) {
          syncFromServerOnce(userId, data.voice)
        }
      } catch {
        // Fall back silently to defaults/local settings if offline.
      } finally {
        if (!cancelled) {
          lastSyncedEditRef.current =
            useVoiceSettingsStore.getState().localEditVersion
          setFetchedForUser(userId)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isAuthenticated, markHydrated, serverSyncedForUser, syncFromServerOnce, userId])

  // Debounce member voice settings updates to PUT /api/v1/me/settings.
  React.useEffect(() => {
    if (!isAuthenticated) {
      lastSyncedEditRef.current = localEditVersion
      return
    }
    if (localEditVersion === lastSyncedEditRef.current) return

    const targetVersion = localEditVersion
    const payloadVoice = voiceSettings
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch("/api/v1/me/settings", {
            method: "PUT",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ voice: payloadVoice }),
          })
          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("settings.voice.errorFallback")
            )
            notify.fromProblem(problem)
            return
          }
          lastSyncedEditRef.current = targetVersion
        } catch {
          notify.fromProblem({ code: "NETWORK" })
        }
      })()
    }, 800)

    return () => window.clearTimeout(timer)
  }, [isAuthenticated, localEditVersion, voiceSettings])

  // Load device voices asynchronously & subscribe to voiceschanged.
  React.useEffect(() => {
    const engine = getEngine()
    if (!engine) return

    let cancelled = false
    void engine.waitForVoices().then((loaded) => {
      if (!cancelled) {
        setVoices(loaded)
        setVoicesLoaded(true)
      }
    })

    const unsubscribe = engine.subscribeVoicesChanged((updated) => {
      if (!cancelled) {
        setVoices(updated)
        setVoicesLoaded(true)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [getEngine])

  const activeLang: TtsLang = currentSentence?.lang ?? (novel.sourceLang === "vi" ? "vi" : activePart === "original" ? novel.sourceLang : "vi")
  const activeLangSettings = voiceSettings[activeLang]

  const voiceSelection = React.useMemo(
    () =>
      selectPreferredVoice(voices, {
        lang: activeLang,
        preferredVoiceURI: activeLangSettings.voiceURI,
        offlineOnly: voiceSettings.offlineOnly,
      }),
    [
      activeLang,
      activeLangSettings.voiceURI,
      voiceSettings.offlineOnly,
      voices,
    ]
  )

  const handleClose = React.useCallback(() => {
    runTokenRef.current += 1
    engineRef.current?.cancel()
    clearTtsHighlights(contentRef.current)
    setSheetOpen(false)
    setNoTranslationNextPrompt(null)
    closePlayer()
    setAnnouncement(t("tts.announceStopped"))
    window.requestAnimationFrame(() => {
      onReturnFocus()
    })
  }, [closePlayer, contentRef, onReturnFocus])

  const handlePause = React.useCallback(() => {
    runTokenRef.current += 1
    engineRef.current?.cancel()
    pausePlayback()
    setAnnouncement(t("tts.announcePaused"))
  }, [pausePlayback])

  const handlePlay = React.useCallback(() => {
    setNoTranslationNextPrompt(null)
    engineRef.current?.cancel()
    playFromCurrent()
    setAnnouncement(t("tts.announceResumed"))
  }, [playFromCurrent])

  const handleTogglePlayPause = React.useCallback(() => {
    if (status === "playing") {
      handlePause()
    } else {
      handlePlay()
    }
  }, [handlePause, handlePlay, status])

  const handlePrev = React.useCallback(() => {
    runTokenRef.current += 1
    engineRef.current?.cancel()
    setNoTranslationNextPrompt(null)
    stepPrev()
  }, [stepPrev])

  const handleNext = React.useCallback(() => {
    runTokenRef.current += 1
    engineRef.current?.cancel()
    setNoTranslationNextPrompt(null)
    stepNext()
  }, [stepNext])

  const sentenceKey = currentSentence
    ? `${chapterId}:${currentSentence.paragraphIndex}:${currentSentence.sentenceIndex}:${playbackSeq}`
    : null

  // Apply CSS Custom Highlight API + data-tts-active attribute once `start` fires (or while paused).
  React.useEffect(() => {
    if (!isOpen || activeChapterId !== chapterId || !currentSentence) {
      clearTtsHighlights(contentRef.current)
      return
    }

    const shouldShowHighlight =
      status === "paused" ||
      (status === "playing" && startedSentenceKey === sentenceKey)

    if (!shouldShowHighlight) {
      if (status !== "playing") {
        clearTtsHighlights(contentRef.current)
      }
      return
    }

    applyTtsHighlight({
      container: contentRef.current,
      paragraphIndex: currentSentence.paragraphIndex,
      part: activePart,
      sentenceStart: currentSentence.start,
      sentenceEnd: currentSentence.end,
      sentenceText: currentSentence.text,
      lang: currentSentence.lang,
      wordOffsetInSentence:
        status === "playing" ? (wordBoundary?.charIndex ?? null) : null,
      wordLength:
        status === "playing" ? (wordBoundary?.charLength ?? null) : null,
      highlightEnabled: voiceSettings.highlight,
    })
  }, [
    activeChapterId,
    activePart,
    chapterId,
    contentRef,
    currentSentence,
    isOpen,
    queueRevision,
    sentenceKey,
    startedSentenceKey,
    status,
    voiceSettings.highlight,
    wordBoundary,
  ])

  // Cleanup highlights and cancel speech if this player unmounts or Activity hides route.
  React.useEffect(() => {
    const container = contentRef.current
    const engine = getEngine()
    return () => {
      runTokenRef.current += 1
      engine?.cancel()
      clearTtsHighlights(container)
    }
  }, [contentRef, getEngine])

  // Prefetch next chapter at >= 80% progress (GET only, never calls translation).
  React.useEffect(() => {
    if (
      !isOpen ||
      activeChapterId !== chapterId ||
      nextNumber === null ||
      !currentSentence ||
      currentSentence.progressRatio < PREFETCH_THRESHOLD
    ) {
      return
    }
    if (prefetchAttemptedRef.current === nextNumber) return
    prefetchAttemptedRef.current = nextNumber

    const nextHref = `/truyen/${novel.slug}/chuong-${nextNumber}`
    router.prefetch(nextHref)

    void fetch(
      `/api/v1/novels/${encodeURIComponent(novel.slug)}/chapters/${nextNumber}`,
      { credentials: "same-origin" }
    )
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as ChapterPayload
      })
      .then((payload) => {
        if (payload) {
          prefetchedNextRef.current = {
            chapterNumber: nextNumber,
            payload,
          }
        }
      })
      .catch(() => {
        // Ignore background prefetch network issues.
      })
  }, [activeChapterId, chapterId, currentSentence, isOpen, nextNumber, novel.slug, router])

  // End-of-chapter auto-next transition handler.
  const handleChapterCompleted = React.useCallback(async () => {
    if (!voiceSettings.autoNextChapter || nextNumber === null) {
      setStatus("ended")
      setAnnouncement(t("tts.announceChapterEnded"))
      return
    }

    let nextPayload =
      prefetchedNextRef.current?.chapterNumber === nextNumber
        ? prefetchedNextRef.current.payload
        : null

    if (!nextPayload) {
      try {
        const res = await fetch(
          `/api/v1/novels/${encodeURIComponent(novel.slug)}/chapters/${nextNumber}`,
          { credentials: "same-origin" }
        )
        if (res.ok) {
          nextPayload = (await res.json()) as ChapterPayload
        }
      } catch {
        nextPayload = null
      }
    }

    const nextHasVietnamese =
      novel.sourceLang === "vi" ||
      (nextPayload?.translation !== null &&
        nextPayload?.translation !== undefined &&
        Object.keys(nextPayload.translation.paragraphs).length > 0)

    if (nextHasVietnamese) {
      setAnnouncement(t("tts.announceAutoNext"))
      scheduleAutoNext(novel.slug, nextNumber)
      router.push(`/truyen/${novel.slug}/chuong-${nextNumber}`)
      return
    }

    setStatus("ended")
    setNoTranslationNextPrompt({ nextNumber })
    setAnnouncement(
      isAuthenticated
        ? t("tts.nextChapterNoTranslationMember")
        : t("tts.nextChapterNoTranslationGuest")
    )
  }, [
    isAuthenticated,
    nextNumber,
    novel.slug,
    novel.sourceLang,
    router,
    scheduleAutoNext,
    setStatus,
    voiceSettings.autoNextChapter,
  ])

  // Main speech synthesis driver effect.
  React.useEffect(() => {
    if (
      !isOpen ||
      activeChapterId !== chapterId ||
      status !== "playing" ||
      !voicesLoaded ||
      !voiceSettingsReady ||
      !currentSentence
    ) {
      return
    }

    const engine = getEngine()
    if (!engine) return

    if (!voiceSelection.voice) {
      setStatus("paused")
      return
    }

    const token = ++runTokenRef.current
    let watchdogId: number | undefined

    if (startedFromAutoNext) {
      watchdogId = window.setTimeout(() => {
        if (runTokenRef.current !== token) return
        runTokenRef.current += 1
        engine.cancel()
        setStatus("blocked")
        setAnnouncement(t("tts.statusBlocked"))
      }, AUTO_NEXT_WATCHDOG_MS)
    }

    void engine
      .speak(currentSentence.text, {
        voiceId: voiceSelection.voice.voiceURI,
        rate: activeLangSettings.rate,
        pitch: activeLangSettings.pitch,
        volume: activeLangSettings.volume,
        lang: currentSentence.lang,
        onStart: () => {
          if (watchdogId !== undefined) {
            window.clearTimeout(watchdogId)
            watchdogId = undefined
          }
          if (runTokenRef.current !== token) return
          if (sentenceKey) {
            setStartedSentenceKey(sentenceKey)
          }
          const targetEl = applyTtsHighlight({
            container: contentRef.current,
            paragraphIndex: currentSentence.paragraphIndex,
            part: activePart,
            sentenceStart: currentSentence.start,
            sentenceEnd: currentSentence.end,
            sentenceText: currentSentence.text,
            lang: currentSentence.lang,
            wordOffsetInSentence: null,
            wordLength: null,
            highlightEnabled: voiceSettings.highlight,
          })
          if (sentenceKey && hasScrolledToCurrentRef.current !== sentenceKey) {
            hasScrolledToCurrentRef.current = sentenceKey
            scrollParagraphIntoViewIfNeeded(targetEl)
          }
        },
        onBoundary: (detail) => {
          if (runTokenRef.current !== token) return
          setWordBoundary({
            charIndex: detail.charIndex,
            charLength: detail.charLength,
          })
        },
      })
      .then(() => {
        if (watchdogId !== undefined) {
          window.clearTimeout(watchdogId)
        }
        if (runTokenRef.current !== token) return
        const hasMore = stepNext()
        if (!hasMore) {
          void handleChapterCompleted()
        }
      })
      .catch(() => {
        if (watchdogId !== undefined) {
          window.clearTimeout(watchdogId)
        }
        if (runTokenRef.current !== token) return
        setStatus("error")
        setAnnouncement(t("tts.statusError"))
      })

    return () => {
      if (watchdogId !== undefined) {
        window.clearTimeout(watchdogId)
      }
      runTokenRef.current += 1
      engine.cancel()
    }
    // We intentionally key synthesis runs by playbackSeq / cursor changes rather than rate/volume tweaks mid-sentence unless desired;
    // changing voice selection or cursor bumps or restarts cleanly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeChapterId,
    chapterId,
    currentSentence?.paragraphIndex,
    currentSentence?.sentenceIndex,
    isOpen,
    playbackSeq,
    status,
    voiceSelection.voice?.voiceURI,
    voiceSettingsReady,
    voicesLoaded,
  ])

  // Handle visibilitychange: remember active sentence when hidden, restart cleanly if browser halted synthesis.
  React.useEffect(() => {
    if (!isOpen || activeChapterId !== chapterId) return

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        wasPlayingWhileHiddenRef.current = status === "playing"
        return
      }
      if (
        document.visibilityState === "visible" &&
        wasPlayingWhileHiddenRef.current
      ) {
        wasPlayingWhileHiddenRef.current = false
        if (status === "playing" && !isSynthesisCurrentlyActive()) {
          engineRef.current?.cancel()
          playFromCurrent()
        }
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [activeChapterId, chapterId, isOpen, playFromCurrent, status])

  // Sleep timer setup when voiceSettings.sleepMinutes changes or player opens.
  const applySleepMinutes = React.useCallback(
    (minutes: SleepMinutes) => {
      updateSettings({ sleepMinutes: minutes })
      if (minutes <= 0) {
        setSleepDeadlineMs(null)
        setSleepTick(null)
        return
      }
      const deadline = Date.now() + minutes * 60_000
      setSleepDeadlineMs(deadline)
      setSleepTick({ deadlineMs: deadline, remainingSec: minutes * 60 })
    },
    [setSleepDeadlineMs, updateSettings]
  )

  React.useEffect(() => {
    if (!isOpen || activeChapterId !== chapterId) return
    if (voiceSettings.sleepMinutes > 0 && sleepDeadlineMs === null) {
      setSleepDeadlineMs(Date.now() + voiceSettings.sleepMinutes * 60_000)
    }
  }, [
    activeChapterId,
    chapterId,
    isOpen,
    setSleepDeadlineMs,
    sleepDeadlineMs,
    voiceSettings.sleepMinutes,
  ])

  React.useEffect(() => {
    if (!isOpen || sleepDeadlineMs === null) {
      return
    }

    const tick = () => {
      const diffSec = Math.ceil((sleepDeadlineMs - Date.now()) / 1000)
      if (diffSec <= 0) {
        setSleepDeadlineMs(null)
        setSleepTick(null)
        if (status === "playing") {
          runTokenRef.current += 1
          engineRef.current?.cancel()
          pausePlayback()
        }
        setAnnouncement(t("tts.announceTimerExpired"))
        notify.info(t("tts.announceTimerExpired"))
        return
      }
      setSleepTick({ deadlineMs: sleepDeadlineMs, remainingSec: diffSec })
    }

    const initialTimer = window.setTimeout(tick, 0)
    const interval = window.setInterval(tick, 1000)
    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(interval)
    }
  }, [isOpen, pausePlayback, setSleepDeadlineMs, sleepDeadlineMs, status])

  const remainingSleepSec =
    isOpen && sleepDeadlineMs !== null && sleepTick?.deadlineMs === sleepDeadlineMs
      ? sleepTick.remainingSec
      : null

  // Space shortcut only when player is open and focus is not in input/slider/button/dialog.
  React.useEffect(() => {
    if (!isOpen || activeChapterId !== chapterId) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return
      }
      if (event.code !== "Space" && event.key !== " ") return
      if (sheetOpen || document.querySelector('[role="dialog"]')) return
      if (isEditableOrControl(event.target)) return

      event.preventDefault()
      handleTogglePlayPause()
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [activeChapterId, chapterId, handleTogglePlayPause, isOpen, sheetOpen])

  useMediaSession({
    enabled: isOpen && activeChapterId === chapterId,
    isPlaying: status === "playing",
    chapterHeading,
    novelTitle: novel.title,
    coverUrl: novel.coverUrl,
    onPlay: handlePlay,
    onPause: handlePause,
    onStop: handleClose,
    onPrevSentence: handlePrev,
    onNextSentence: handleNext,
  })

  useWakeLock(
    isOpen &&
      activeChapterId === chapterId &&
      status === "playing" &&
      keepAwake === "while-listening"
  )

  if (!isOpen || activeChapterId !== chapterId) {
    return null
  }

  const rateFormatted = formatNumber(activeLangSettings.rate, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

  const statusText =
    status === "playing"
      ? t("tts.statusPlaying")
      : status === "paused"
        ? t("tts.statusPaused")
        : status === "blocked"
          ? t("tts.statusBlocked")
          : status === "ended"
            ? t("tts.statusEnded")
            : status === "error"
              ? t("tts.statusError")
              : t("tts.statusIdle")

  return (
    <>
      <div
        role="region"
        aria-label={t("tts.playerRegionAria")}
        data-tts-player="true"
        className="reader-surface fixed inset-x-0 bottom-0 z-40 border-t shadow-lg backdrop-blur-md"
      >
        <div aria-live="polite" className="sr-only">
          {announcement}
        </div>

        <div className="mx-auto flex w-full max-w-4xl flex-col gap-2 px-3 py-2.5 sm:px-4">
          {voicesLoaded && voiceSelection.reason !== "ok" ? (
            <InlineAlert
              variant="warning"
              title={
                voiceSelection.reason === "no_voices_for_lang"
                  ? t("tts.noVoiceTitle", {
                      lang: t(`settings.voice.languages.${activeLang}`),
                    })
                  : t("tts.offlineBlockedTitle", {
                      lang: t(`settings.voice.languages.${activeLang}`),
                    })
              }
              description={
                voiceSelection.reason === "no_voices_for_lang" ? (
                  <div className="space-y-1 text-xs">
                    <p>{t("tts.noVoiceDesc")}</p>
                    <p>{t("tts.osGuideWindows")}</p>
                    <p>{t("tts.osGuideMac")}</p>
                  </div>
                ) : (
                  t("tts.offlineBlockedDesc")
                )
              }
              action={
                voiceSelection.reason === "offline_only_blocked" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => updateSettings({ offlineOnly: false })}
                  >
                    {t("tts.disableOfflineOnly")}
                  </Button>
                ) : undefined
              }
            />
          ) : null}

          {status === "blocked" ? (
            <InlineAlert
              variant="info"
              description={t("tts.statusBlocked")}
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={handlePlay}
                >
                  <PlayIcon aria-hidden="true" className="size-4" />
                  <span>{t("tts.continueListening")}</span>
                </Button>
              }
            />
          ) : null}

          {noTranslationNextPrompt ? (
            <InlineAlert
              variant="info"
              description={
                isAuthenticated
                  ? t("tts.nextChapterNoTranslationMember")
                  : t("tts.nextChapterNoTranslationGuest")
              }
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild size="sm" variant="primary">
                    <Link
                      href={`/truyen/${novel.slug}/chuong-${noTranslationNextPrompt.nextNumber}`}
                    >
                      {t("tts.openNextChapter")}
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setNoTranslationNextPrompt(null)}
                  >
                    {t("common.actions.close")}
                  </Button>
                </div>
              }
            />
          ) : null}

          {status === "error" ? (
            <InlineAlert variant="error" description={t("tts.statusError")} />
          ) : null}

          {!currentSentence ? (
            <InlineAlert
              variant="info"
              description={t("tts.emptySpeakableTitle")}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Badge variant="secondary" className="font-medium">
                  {statusText}
                </Badge>
                {currentSentence ? (
                  <span className="text-[var(--reader-muted-fg)] tabular-nums">
                    {t("tts.progressLabel", {
                      paragraph: formatNumber(currentSentence.paragraphIndex + 1),
                      sentence: formatNumber(currentSentence.sentenceNumber),
                      total: formatNumber(currentSentence.totalSentences),
                    })}
                  </span>
                ) : null}
                {remainingSleepSec !== null ? (
                  <Badge variant="outline" className="gap-1 tabular-nums">
                    <ClockIcon aria-hidden="true" className="size-3" />
                    <span>
                      {t("tts.sleepCountdown", {
                        time: formatCountdown(remainingSleepSec),
                      })}
                    </span>
                  </Badge>
                ) : null}
              </div>

              {currentSentence ? (
                <p className="mt-0.5 truncate text-xs text-[var(--reader-muted-fg)]">
                  {currentSentence.text}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <IconButton
                icon={<SkipBackIcon className="size-4" />}
                label={t("tts.prevSentence")}
                size="icon-sm"
                variant="ghost"
                disabled={!currentSentence}
                className="min-h-9 min-w-9 text-current hover:bg-current/10"
                onClick={handlePrev}
              />

              <Button
                type="button"
                variant="primary"
                size="icon-sm"
                aria-label={
                  status === "playing" ? t("tts.pause") : t("tts.play")
                }
                disabled={!currentSentence || voiceSelection.voice === null}
                className="min-h-9 min-w-9"
                onClick={handleTogglePlayPause}
              >
                {status === "playing" ? (
                  <PauseIcon aria-hidden="true" className="size-4" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-4" />
                )}
              </Button>

              <IconButton
                icon={<SkipForwardIcon className="size-4" />}
                label={t("tts.nextSentence")}
                size="icon-sm"
                variant="ghost"
                disabled={!currentSentence}
                className="min-h-9 min-w-9 text-current hover:bg-current/10"
                onClick={handleNext}
              />

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 border-[var(--reader-border)] bg-transparent px-2 text-xs font-semibold text-current hover:bg-current/10"
                onClick={() => setSheetOpen(true)}
              >
                <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
                <span className="sr-only">{`${t("tts.expandSettings")} `}</span>
                <span className="tabular-nums">{`${rateFormatted}×`}</span>
              </Button>

              <IconButton
                icon={<XIcon className="size-4" />}
                label={t("tts.closePlayer")}
                size="icon-sm"
                variant="ghost"
                className="min-h-9 min-w-9 text-current hover:bg-current/10"
                onClick={handleClose}
              />
            </div>
          </div>
        </div>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className="max-h-[85vh] overflow-y-auto sm:max-h-screen sm:w-96 sm:max-w-sm"
        >
          <SheetHeader className="border-b border-border pb-3">
            <SheetTitle>{t("tts.sheetTitle")}</SheetTitle>
            <SheetDescription>{t("tts.sheetDesc")}</SheetDescription>
          </SheetHeader>

          <div className="space-y-5 px-4 pb-6">
            <VoicePicker
              lang={activeLang}
              voices={voices}
              voicesLoaded={voicesLoaded}
              compact
            />

            <Separator />

            <div className="space-y-2">
              <Label htmlFor="tts-sleep-select" className="text-sm font-medium">
                {t("tts.sleepTimerLabel")}
              </Label>
              <Select
                value={String(voiceSettings.sleepMinutes)}
                onValueChange={(value) => {
                  const parsed = Number(value) as SleepMinutes
                  if (SLEEP_OPTIONS.includes(parsed)) {
                    applySleepMinutes(parsed)
                  }
                }}
              >
                <SelectTrigger id="tts-sleep-select" className="w-full min-w-0 max-w-full overflow-hidden">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SLEEP_OPTIONS.map((minutes) => (
                    <SelectItem key={minutes} value={String(minutes)}>
                      {t(`tts.sleepOptions.${minutes}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="tts-offline-switch" className="text-sm font-medium">
                    {t("tts.offlineOnlyLabel")}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t("tts.offlineOnlyHint")}
                  </p>
                </div>
                <Switch
                  id="tts-offline-switch"
                  checked={voiceSettings.offlineOnly}
                  onCheckedChange={(checked) =>
                    updateSettings({ offlineOnly: checked })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="tts-highlight-switch" className="text-sm font-medium">
                  {t("tts.highlightLabel")}
                </Label>
                <Switch
                  id="tts-highlight-switch"
                  checked={voiceSettings.highlight}
                  onCheckedChange={(checked) =>
                    updateSettings({ highlight: checked })
                  }
                />
              </div>

              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="tts-autonext-switch" className="text-sm font-medium">
                    {t("tts.autoNextLabel")}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t("tts.autoNextHint")}
                  </p>
                </div>
                <Switch
                  id="tts-autonext-switch"
                  checked={voiceSettings.autoNextChapter}
                  onCheckedChange={(checked) =>
                    updateSettings({ autoNextChapter: checked })
                  }
                />
              </div>
            </div>

            <Separator />

            <Button asChild variant="outline" className="w-full">
              <Link href="/me/cai-dat/giong-doc">
                <Settings2Icon aria-hidden="true" className="size-4" />
                <span>{t("tts.openFullSettings")}</span>
              </Link>
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
