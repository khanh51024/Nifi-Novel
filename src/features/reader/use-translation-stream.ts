"use client"

import * as React from "react"
import { create } from "zustand"

import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import {
  formatTranslationProblem,
  parseReaderProblem,
} from "@/features/reader/reader-api"
import {
  appendParagraph as ttsAppendParagraph,
  isTtsPlayerOpen,
  replaceParagraph as ttsReplaceParagraph,
  setSource as ttsSetSource,
} from "@/features/tts/index"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import {
  type TranslateRequest,
  translationEventSchema,
  translationStateSchema,
} from "@/lib/contracts/translation"
import { parseNdjsonStream } from "@/lib/utils/ndjson"

const MAX_BUSY_POLL_MS = 5 * 60 * 1000
const MAX_PARTIAL_CONTINUATIONS = 40

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export type TranslationPhase =
  | "idle"
  | "streaming"
  | "busy"
  | "done"
  | "error"

export interface TranslationStreamState {
  chapterId: string | null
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
  retryAfterSec: number | null
  retryable: boolean
  errorCode: string | null
  errorMessage: string | null
  announcement: string
  hasLiveProse: boolean
  completedRevision: number

  initChapter: (
    chapterId: string,
    totalParagraphs: number,
    initialTranslation: ChapterPayload["translation"]
  ) => void
  resetForErrorRetry: () => void
  setStatePatch: (patch: Partial<TranslationStreamState>) => void
}

function initialPhaseFromServer(
  translation: ChapterPayload["translation"]
): TranslationPhase {
  if (!translation) return "idle"
  if (translation.status === "done") return "done"
  if (translation.status === "failed") return "error"
  return "idle"
}

export const useTranslationStreamStore = create<TranslationStreamState>(
  (set, get) => ({
    chapterId: null,
    phase: "idle",
    translationId: null,
    title: null,
    paragraphs: {},
    draftTitle: null,
    draftParagraphs: {},
    isRetranslating: false,
    totalParagraphs: 0,
    isStale: false,
    isSourceOutdated: false,
    retryAfterSec: null,
    retryable: false,
    errorCode: null,
    errorMessage: null,
    announcement: "",
    hasLiveProse: false,
    completedRevision: 0,

    initChapter: (chapterId, totalParagraphs, initialTranslation) => {
      const current = get()
      if (current.chapterId === chapterId) {
        return
      }
      set({
        chapterId,
        phase: initialPhaseFromServer(initialTranslation),
        translationId: initialTranslation?.id ?? null,
        title: initialTranslation?.title ?? null,
        paragraphs: initialTranslation ? { ...initialTranslation.paragraphs } : {},
        draftTitle: null,
        draftParagraphs: {},
        isRetranslating: false,
        totalParagraphs:
          initialTranslation?.totalParagraphs ?? totalParagraphs,
        isStale: initialTranslation ? initialTranslation.isStale : false,
        isSourceOutdated: initialTranslation
          ? initialTranslation.isSourceOutdated
          : false,
        retryAfterSec: null,
        retryable: initialTranslation?.status === "failed",
        errorCode: null,
        errorMessage: null,
        announcement: "",
        hasLiveProse: false,
        completedRevision: 0,
      })
    },

    resetForErrorRetry: () => {
      set({
        errorCode: null,
        errorMessage: null,
      })
    },

    setStatePatch: (patch) => {
      set(patch)
    },
  })
)

interface BufferedStreamUpdates {
  title?: string
  paragraphs: Map<number, string>
  replacements: Map<number, string>
}

export interface UseTranslationStreamOptions {
  chapterId: string
  totalParagraphs: number
  initialTranslation: ChapterPayload["translation"]
}

export interface UseTranslationStreamResult {
  state: TranslationStreamState
  startTranslation: (options?: {
    translationId?: string | null
    force?: boolean
  }) => void
  cancelTranslation: () => void
}

export interface ReaderChapterDataContextValue {
  originalParagraphs: readonly string[]
  initialTranslation: ChapterPayload["translation"]
}

export const ReaderChapterDataContext =
  React.createContext<ReaderChapterDataContextValue | null>(null)

export function useReaderChapterData(): ReaderChapterDataContextValue {
  const ctx = React.useContext(ReaderChapterDataContext)
  if (!ctx) {
    throw new Error(
      "useReaderChapterData must be used within ReaderChapterDataContext"
    )
  }
  return ctx
}

export interface ReaderTranslationContextValue {
  startTranslation: (options?: {
    translationId?: string | null
    force?: boolean
  }) => void
  cancelTranslation: () => void
  openFeedbackDialog: (paragraphIndex?: number) => void
}

export const ReaderTranslationContext =
  React.createContext<ReaderTranslationContextValue | null>(null)

export function useReaderTranslationActions(): ReaderTranslationContextValue {
  const ctx = React.useContext(ReaderTranslationContext)
  if (!ctx) {
    throw new Error(
      "useReaderTranslationActions must be used within ReaderTranslationContext"
    )
  }
  return ctx
}

/**
 * Manages streaming AI chapter translation via POST /api/v1/chapters/{id}/translations
 * and busy polling via GET /api/v1/translations/{id}, batching DOM state updates per
 * animation frame and pushing streamed paragraphs to the active TTS queue.
 */
export function useTranslationStream({
  chapterId,
  totalParagraphs,
  initialTranslation,
}: UseTranslationStreamOptions): UseTranslationStreamResult {
  const state = useTranslationStreamStore()
  const abortRef = React.useRef<AbortController | null>(null)
  const pollTimerRef = React.useRef<number | null>(null)
  const rafIdRef = React.useRef<number | null>(null)
  const runIdRef = React.useRef(0)
  const bufferRef = React.useRef<BufferedStreamUpdates>({
    paragraphs: new Map(),
    replacements: new Map(),
  })

  const clearTimersAndRaf = React.useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current)
      pollTimerRef.current = null
    }
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
  }, [])

  const flushBufferedUpdates = React.useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
    const buf = bufferRef.current
    const hasTitle = buf.title !== undefined
    const hasParagraphs = buf.paragraphs.size > 0
    const hasReplacements = buf.replacements.size > 0
    if (!hasTitle && !hasParagraphs && !hasReplacements) {
      return
    }

    const nextTitle = buf.title
    const nextParagraphs = new Map(buf.paragraphs)
    const nextReplacements = new Map(buf.replacements)
    buf.title = undefined
    buf.paragraphs.clear()
    buf.replacements.clear()

    useTranslationStreamStore.setState((prev) => {
      if (prev.chapterId !== chapterId) return prev

      if (prev.isRetranslating) {
        const mergedDraft = { ...prev.draftParagraphs }
        for (const [idx, text] of nextParagraphs) {
          mergedDraft[String(idx)] = text
        }
        for (const [idx, text] of nextReplacements) {
          mergedDraft[String(idx)] = text
        }
        return {
          draftTitle: hasTitle ? (nextTitle ?? prev.draftTitle) : prev.draftTitle,
          draftParagraphs: mergedDraft,
        }
      }

      const merged = { ...prev.paragraphs }
      for (const [idx, text] of nextParagraphs) {
        merged[String(idx)] = text
      }
      for (const [idx, text] of nextReplacements) {
        merged[String(idx)] = text
      }
      return {
        title: hasTitle ? (nextTitle ?? prev.title) : prev.title,
        paragraphs: merged,
        hasLiveProse: true,
      }
    })
  }, [chapterId])

  const scheduleBufferFlush = React.useCallback(() => {
    if (rafIdRef.current !== null) return
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null
      flushBufferedUpdates()
    })
  }, [flushBufferedUpdates])

  const cancelTranslation = React.useCallback(() => {
    runIdRef.current += 1
    clearTimersAndRaf()
    bufferRef.current = { paragraphs: new Map(), replacements: new Map() }
    abortRef.current?.abort()
    abortRef.current = null
  }, [clearTimersAndRaf])

  useIsomorphicLayoutEffect(() => {
    useTranslationStreamStore
      .getState()
      .initChapter(chapterId, totalParagraphs, initialTranslation)
  }, [chapterId, initialTranslation, totalParagraphs])

  React.useEffect(() => {
    return () => {
      cancelTranslation()
    }
  }, [cancelTranslation, chapterId])

  const finalizeCompleted = React.useCallback(
    (finalTranslationId: string, finalIsStale?: boolean) => {
      flushBufferedUpdates()
      const current = useTranslationStreamStore.getState()
      if (current.chapterId !== chapterId) return

      const finalParagraphs = current.isRetranslating
        ? current.draftParagraphs
        : current.paragraphs
      const finalTitle = current.isRetranslating
        ? (current.draftTitle ?? current.title)
        : current.title

      useTranslationStreamStore.setState((prev) => ({
        phase: "done",
        translationId: finalTranslationId,
        title: finalTitle,
        paragraphs: finalParagraphs,
        draftTitle: null,
        draftParagraphs: {},
        isRetranslating: false,
        isStale: finalIsStale !== undefined ? finalIsStale : prev.isStale,
        isSourceOutdated: false,
        retryAfterSec: null,
        retryable: false,
        errorCode: null,
        errorMessage: null,
        hasLiveProse: true,
        completedRevision: prev.completedRevision + 1,
        announcement: t("reader.translate.announceCompleted"),
      }))

      if (isTtsPlayerOpen()) {
        const ordered = Object.entries(finalParagraphs)
          .map(([k, text]) => ({ index: Number(k), text, lang: "vi" as const }))
          .filter((item) => Number.isInteger(item.index) && item.text.length > 0)
          .sort((a, b) => a.index - b.index)
        if (ordered.length > 0) {
          ttsSetSource(ordered, "vi")
        }
      }
    },
    [chapterId, flushBufferedUpdates]
  )

  const pollBusyTranslation = React.useCallback(
    async (
      translationId: string,
      initialRetryAfterSec: number,
      runId: number
    ): Promise<{ resumeTranslationId: string } | "finished"> => {
      const startedAtMs = Date.now()
      let currentId = translationId
      let retryAfterSec = initialRetryAfterSec
      let attempt = 0

      while (true) {
        if (runIdRef.current !== runId) return "finished"
        const controller = abortRef.current
        if (!controller || controller.signal.aborted) return "finished"

        const elapsed = Date.now() - startedAtMs
        if (elapsed >= MAX_BUSY_POLL_MS) {
          useTranslationStreamStore.setState({
            phase: "error",
            retryable: true,
            retryAfterSec: null,
            errorMessage: t("reader.translate.busyTimeoutDesc"),
            announcement: t("reader.translate.busyTimeoutDesc"),
          })
          return "finished"
        }

        const baseDelay = Math.max(1, retryAfterSec)
        const nextDelaySec = Math.min(
          20,
          Math.round(baseDelay * Math.pow(1.35, attempt))
        )
        const waitMs = Math.min(
          nextDelaySec * 1000,
          Math.max(250, MAX_BUSY_POLL_MS - elapsed)
        )

        useTranslationStreamStore.setState({
          retryAfterSec: Math.ceil(waitMs / 1000),
        })

        await new Promise<void>((resolve) => {
          pollTimerRef.current = window.setTimeout(() => {
            pollTimerRef.current = null
            resolve()
          }, waitMs)
        })

        if (runIdRef.current !== runId || controller.signal.aborted) {
          return "finished"
        }

        try {
          const response = await fetch(
            `/api/v1/translations/${encodeURIComponent(currentId)}`,
            {
              method: "GET",
              credentials: "same-origin",
              signal: controller.signal,
            }
          )

          if (runIdRef.current !== runId || controller.signal.aborted) {
            return "finished"
          }

          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("reader.translate.errorAiUnavailable")
            )
            const msg = formatTranslationProblem(problem)
            useTranslationStreamStore.setState({
              phase: "error",
              isRetranslating: false,
              errorCode: problem.code,
              errorMessage: msg,
              retryable:
                problem.code !== "FORBIDDEN" && problem.code !== "UNAUTHENTICATED",
              announcement: msg,
            })
            notify.fromProblem(problem)
            return "finished"
          }

          const raw: unknown = await response.json()
          const parsed = translationStateSchema.safeParse(raw)
          if (!parsed.success) {
            throw new Error("Invalid translation state payload")
          }

          const data = parsed.data
          const prev = useTranslationStreamStore.getState()
          const prevMap = prev.isRetranslating
            ? prev.draftParagraphs
            : prev.paragraphs

          for (const [k, text] of Object.entries(data.paragraphs)) {
            const idx = Number(k)
            if (
              !prev.isRetranslating &&
              isTtsPlayerOpen() &&
              Number.isInteger(idx) &&
              text &&
              prevMap[k] !== text
            ) {
              if (prevMap[k]) {
                ttsReplaceParagraph(idx, text, "vi")
              } else {
                ttsAppendParagraph(idx, text, "vi")
              }
            }
          }

          useTranslationStreamStore.setState((current) => {
            if (current.chapterId !== chapterId) return current
            if (current.isRetranslating) {
              return {
                translationId: data.id,
                draftTitle: data.title ?? current.draftTitle,
                draftParagraphs: {
                  ...current.draftParagraphs,
                  ...data.paragraphs,
                },
                totalParagraphs: data.totalParagraphs,
                isStale: data.isStale,
              }
            }
            return {
              translationId: data.id,
              title: data.title ?? current.title,
              paragraphs: { ...current.paragraphs, ...data.paragraphs },
              totalParagraphs: data.totalParagraphs,
              isStale: data.isStale,
              isSourceOutdated: data.isSourceOutdated,
              hasLiveProse:
                current.hasLiveProse || Object.keys(data.paragraphs).length > 0,
            }
          })

          if (data.status === "done") {
            finalizeCompleted(data.id, data.isStale)
            return "finished"
          }

          if (data.status === "failed") {
            const msg = t("reader.translate.announcePartialFailed")
            useTranslationStreamStore.setState({
              phase: "error",
              isRetranslating: false,
              retryable: true,
              retryAfterSec: null,
              errorMessage: t("reader.failedTranslationDesc"),
              announcement: msg,
            })
            return "finished"
          }

          if (data.status === "processing" && !data.leaseActive) {
            useTranslationStreamStore.setState({
              phase: "streaming",
              retryAfterSec: null,
            })
            return { resumeTranslationId: data.id }
          }

          currentId = data.id
          retryAfterSec = data.retryAfter ?? initialRetryAfterSec
          attempt += 1
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            return "finished"
          }
          if (runIdRef.current !== runId) return "finished"
          const msg = t("errors.NETWORK")
          useTranslationStreamStore.setState({
            phase: "error",
            isRetranslating: false,
            retryable: true,
            errorCode: "NETWORK",
            errorMessage: msg,
            announcement: msg,
          })
          return "finished"
        }
      }
    },
    [chapterId, finalizeCompleted]
  )

  const executePostStream = React.useCallback(
    async ({
      translationId: initialTranslationId,
      force: initialForce,
      runId,
    }: {
      translationId: string | null
      force: boolean
      runId: number
    }) => {
      let currentTranslationId = initialTranslationId
      let currentForce = initialForce
      let partialCount = 0
      let lastPartialIndex: number | null = null

      while (true) {
        if (runIdRef.current !== runId) return
        const controller = abortRef.current
        if (!controller || controller.signal.aborted) return

        const payload: TranslateRequest = {
          translationId: currentTranslationId,
          force: currentForce,
        }

        let continueAction:
          | { kind: "partial"; translationId: string; nextIndex: number }
          | { kind: "resume"; translationId: string }
          | null = null

        try {
          const response = await fetch(
            `/api/v1/chapters/${encodeURIComponent(chapterId)}/translations`,
            {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify(payload),
              signal: controller.signal,
            }
          )

          if (runIdRef.current !== runId || controller.signal.aborted) return

          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("reader.translate.errorAiUnavailable")
            )
            const msg = formatTranslationProblem(problem)
            const wasRetranslating =
              useTranslationStreamStore.getState().isRetranslating

            useTranslationStreamStore.setState(() => ({
              phase: wasRetranslating ? "done" : "error",
              isRetranslating: false,
              draftTitle: null,
              draftParagraphs: {},
              errorCode: problem.code,
              errorMessage: msg,
              retryable:
                problem.code === "AI_UNAVAILABLE" ||
                problem.code === "RATE_LIMITED" ||
                problem.code === "INTERNAL" ||
                problem.code === "NETWORK",
              announcement: msg,
            }))
            notify.fromProblem(problem)
            return
          }

          if (!response.body) {
            throw new Error("Missing NDJSON response stream")
          }

          let gotTerminal = false
          for await (const event of parseNdjsonStream(
            response.body,
            translationEventSchema
          )) {
            if (runIdRef.current !== runId || controller.signal.aborted) return

            switch (event.type) {
              case "meta": {
                const incomingParagraphs = event.paragraphs ?? {}
                const isRetranslating =
                  useTranslationStreamStore.getState().isRetranslating

                if (
                  !isRetranslating &&
                  isTtsPlayerOpen() &&
                  Object.keys(incomingParagraphs).length > 0
                ) {
                  for (const [k, text] of Object.entries(incomingParagraphs)) {
                    const idx = Number(k)
                    if (Number.isInteger(idx) && text) {
                      ttsAppendParagraph(idx, text, "vi")
                    }
                  }
                }

                useTranslationStreamStore.setState((prev) => {
                  if (prev.chapterId !== chapterId) return prev
                  const staleFlag = event.stale

                  if (prev.isRetranslating) {
                    return {
                      translationId: event.translationId,
                      totalParagraphs: event.totalParagraphs,
                      draftTitle: event.title ?? prev.draftTitle,
                      draftParagraphs: {
                        ...prev.draftParagraphs,
                        ...incomingParagraphs,
                      },
                      isStale: staleFlag,
                      isSourceOutdated: prev.isSourceOutdated,
                      phase: event.status === "busy" ? "busy" : "streaming",
                      retryAfterSec: event.retryAfter ?? null,
                    }
                  }

                  return {
                    translationId: event.translationId,
                    totalParagraphs: event.totalParagraphs,
                    title: event.title ?? prev.title,
                    paragraphs: {
                      ...prev.paragraphs,
                      ...incomingParagraphs,
                    },
                    isStale: staleFlag,
                    isSourceOutdated:
                      event.status === "busy" ? prev.isSourceOutdated : false,
                    phase:
                      event.status === "cached"
                        ? "done"
                        : event.status === "busy"
                          ? "busy"
                          : "streaming",
                    retryAfterSec: event.retryAfter ?? null,
                    hasLiveProse:
                      prev.hasLiveProse ||
                      event.status === "cached" ||
                      event.status === "started" ||
                      event.status === "resumed" ||
                      Object.keys(incomingParagraphs).length > 0,
                    announcement:
                      event.status === "busy"
                        ? t("reader.translate.announceBusy", {
                            seconds: event.retryAfter ?? 3,
                          })
                        : prev.announcement,
                  }
                })

                if (event.status === "cached") {
                  gotTerminal = true
                  finalizeCompleted(event.translationId, event.stale)
                  return
                }

                if (event.status === "busy") {
                  gotTerminal = true
                  const pollOutcome = await pollBusyTranslation(
                    event.translationId,
                    event.retryAfter ?? 3,
                    runId
                  )
                  if (pollOutcome === "finished") {
                    return
                  }
                  continueAction = {
                    kind: "resume",
                    translationId: pollOutcome.resumeTranslationId,
                  }
                }
                break
              }

              case "title": {
                bufferRef.current.title = event.text
                scheduleBufferFlush()
                break
              }

              case "paragraph": {
                bufferRef.current.paragraphs.set(event.index, event.text)
                scheduleBufferFlush()
                if (
                  !useTranslationStreamStore.getState().isRetranslating &&
                  isTtsPlayerOpen()
                ) {
                  ttsAppendParagraph(event.index, event.text, "vi")
                }
                break
              }

              case "replace": {
                bufferRef.current.replacements.set(event.index, event.text)
                scheduleBufferFlush()
                if (
                  !useTranslationStreamStore.getState().isRetranslating &&
                  isTtsPlayerOpen()
                ) {
                  ttsReplaceParagraph(event.index, event.text, "vi")
                }
                break
              }

              case "partial": {
                gotTerminal = true
                flushBufferedUpdates()
                if (
                  partialCount >= MAX_PARTIAL_CONTINUATIONS ||
                  (lastPartialIndex !== null &&
                    event.nextIndex <= lastPartialIndex)
                ) {
                  const msg = t("reader.translate.announcePartialFailed")
                  useTranslationStreamStore.setState({
                    phase: "error",
                    isRetranslating: false,
                    retryable: true,
                    errorMessage: t("reader.failedTranslationDesc"),
                    announcement: msg,
                  })
                  return
                }
                continueAction = {
                  kind: "partial",
                  translationId: event.translationId,
                  nextIndex: event.nextIndex,
                }
                break
              }

              case "done": {
                gotTerminal = true
                finalizeCompleted(event.translationId)
                return
              }

              case "error": {
                gotTerminal = true
                flushBufferedUpdates()
                const msg = formatTranslationProblem({
                  code: event.code,
                  detail: event.message,
                })
                const wasRetranslating =
                  useTranslationStreamStore.getState().isRetranslating

                useTranslationStreamStore.setState((prev) => ({
                  phase: wasRetranslating ? "done" : "error",
                  isRetranslating: false,
                  draftTitle: null,
                  draftParagraphs: {},
                  errorCode: event.code,
                  errorMessage: msg,
                  retryable: event.retryable,
                  announcement:
                    event.retryable && Object.keys(prev.paragraphs).length > 0
                      ? t("reader.translate.announcePartialFailed")
                      : msg,
                }))
                notify.fromProblem({ code: event.code, detail: event.message })
                return
              }
            }

            if (continueAction) {
              break
            }
          }

          if (continueAction?.kind === "partial") {
            currentTranslationId = continueAction.translationId
            currentForce = false
            partialCount += 1
            lastPartialIndex = continueAction.nextIndex
            continue
          }
          if (continueAction?.kind === "resume") {
            currentTranslationId = continueAction.translationId
            currentForce = false
            partialCount = 0
            lastPartialIndex = null
            continue
          }

          if (!gotTerminal && runIdRef.current === runId) {
            flushBufferedUpdates()
            const current = useTranslationStreamStore.getState()
            if (current.phase === "streaming") {
              const msg = t("reader.translate.announcePartialFailed")
              useTranslationStreamStore.setState({
                phase: "error",
                isRetranslating: false,
                retryable: Boolean(current.translationId),
                errorMessage: t("reader.failedTranslationDesc"),
                announcement: msg,
              })
            }
          }
          return
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            return
          }
          if (runIdRef.current !== runId) return
          flushBufferedUpdates()
          const msg = t("errors.NETWORK")
          useTranslationStreamStore.setState((prev) => ({
            phase: prev.isRetranslating ? "done" : "error",
            isRetranslating: false,
            draftTitle: null,
            draftParagraphs: {},
            errorCode: "NETWORK",
            errorMessage: msg,
            retryable: true,
            announcement: msg,
          }))
          notify.fromProblem({ code: "NETWORK" })
          return
        }
      }
    },
    [
      chapterId,
      finalizeCompleted,
      flushBufferedUpdates,
      pollBusyTranslation,
      scheduleBufferFlush,
    ]
  )

  const startTranslation = React.useCallback(
    (options?: { translationId?: string | null; force?: boolean }) => {
      cancelTranslation()
      const controller = new AbortController()
      abortRef.current = controller
      const runId = ++runIdRef.current

      const current = useTranslationStreamStore.getState()
      const force = Boolean(options?.force)
      const hasExistingDone =
        Object.keys(current.paragraphs).length > 0 && current.phase === "done"
      const retranslating = force && hasExistingDone

      useTranslationStreamStore.setState({
        phase: "streaming",
        isRetranslating: retranslating,
        draftTitle: retranslating ? null : current.draftTitle,
        draftParagraphs: retranslating ? {} : current.draftParagraphs,
        errorCode: null,
        errorMessage: null,
        retryAfterSec: null,
        retryable: false,
        announcement: t("reader.translate.announceStarted"),
      })

      void executePostStream({
        translationId:
          options?.translationId !== undefined
            ? options.translationId
            : force
              ? null
              : current.translationId,
        force,
        runId,
      })
    },
    [cancelTranslation, executePostStream]
  )

  return {
    state,
    startTranslation,
    cancelTranslation,
  }
}
