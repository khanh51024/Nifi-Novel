"use client"

import * as React from "react"
import { create } from "zustand"

import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import {
  loadTranslationContracts,
  type TranslationContractsModule,
} from "@/features/reader/load-translation-contracts"
import {
  formatTranslationProblem,
  parseReaderProblem,
} from "@/features/reader/reader-api"
import {
  usePrivateTranslationStore,
  type PrivateChapterStreamState,
} from "@/features/reader/use-private-translation"
import {
  appendParagraph as ttsAppendParagraph,
  isTtsPlayerOpen,
  replaceParagraph as ttsReplaceParagraph,
  setSource as ttsSetSource,
} from "@/features/tts/index"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import type {
  TranslateRequest,
  TranslationState,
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

export interface TranslationStreamSlice {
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
}

export interface TranslationStreamState extends TranslationStreamSlice {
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
        paragraphs: initialTranslation
          ? { ...initialTranslation.paragraphs }
          : {},
        draftTitle: null,
        draftParagraphs: {},
        isRetranslating: false,
        totalParagraphs: initialTranslation?.totalParagraphs ?? totalParagraphs,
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

/** A newer stream message must not stay hidden behind an older variant-change message. */
function clearVariantAnnouncement() {
  if (usePrivateTranslationStore.getState().variantAnnouncement) {
    usePrivateTranslationStore.setState({ variantAnnouncement: "" })
  }
}

interface BufferedStreamUpdates {
  title?: string
  paragraphs: Map<number, string>
  replacements: Map<number, string>
}

interface StreamRunnerAdapter {
  chapterId: string
  postUrl: string
  pollUrl: (translationId: string) => string
  parsePollPayload: (
    raw: unknown,
    contracts: TranslationContractsModule
  ) => TranslationState | null
  getState: () => TranslationStreamSlice
  setState: (
    updater:
      | Partial<TranslationStreamSlice>
      | ((prev: TranslationStreamSlice) => Partial<TranslationStreamSlice>)
  ) => void
  isTtsTargetActive: () => boolean
  defaultForceTranslationId: (currentId: string | null) => string | null
  onMeta?: (event: { translationId: string; status: string }) => void
  onCompleted?: () => void
  onError?: (code: string | null) => void
}

function useNdjsonTranslationRunner(adapter: StreamRunnerAdapter) {
  const adapterRef = React.useRef(adapter)
  React.useLayoutEffect(() => {
    adapterRef.current = adapter
  })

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

    const currentAdapter = adapterRef.current
    currentAdapter.setState((prev) => {
      if (prev.chapterId !== currentAdapter.chapterId) return {}

      if (prev.isRetranslating) {
        const mergedDraft = { ...prev.draftParagraphs }
        for (const [idx, text] of nextParagraphs) {
          mergedDraft[String(idx)] = text
        }
        for (const [idx, text] of nextReplacements) {
          mergedDraft[String(idx)] = text
        }
        return {
          draftTitle: hasTitle
            ? (nextTitle ?? prev.draftTitle)
            : prev.draftTitle,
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
  }, [])

  const scheduleBufferFlush = React.useCallback(() => {
    if (rafIdRef.current !== null) return
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null
      flushBufferedUpdates()
    })
  }, [flushBufferedUpdates])

  const cancel = React.useCallback(() => {
    runIdRef.current += 1
    clearTimersAndRaf()
    bufferRef.current = { paragraphs: new Map(), replacements: new Map() }
    abortRef.current?.abort()
    abortRef.current = null
  }, [clearTimersAndRaf])

  React.useEffect(() => {
    return () => {
      cancel()
    }
  }, [adapter.chapterId, cancel])

  const finalizeCompleted = React.useCallback(
    (finalTranslationId: string, finalIsStale?: boolean) => {
      flushBufferedUpdates()
      const currentAdapter = adapterRef.current
      const current = currentAdapter.getState()
      if (current.chapterId !== currentAdapter.chapterId) return

      const finalParagraphs = current.isRetranslating
        ? current.draftParagraphs
        : current.paragraphs
      const finalTitle = current.isRetranslating
        ? (current.draftTitle ?? current.title)
        : current.title

      currentAdapter.setState((prev) => ({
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
      currentAdapter.onCompleted?.()

      if (isTtsPlayerOpen() && currentAdapter.isTtsTargetActive()) {
        const ordered = Object.entries(finalParagraphs)
          .map(([k, text]) => ({ index: Number(k), text, lang: "vi" as const }))
          .filter((item) => Number.isInteger(item.index) && item.text.length > 0)
          .sort((a, b) => a.index - b.index)
        if (ordered.length > 0) {
          ttsSetSource(ordered, "vi")
        }
      }
    },
    [flushBufferedUpdates]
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

        const currentAdapter = adapterRef.current
        const elapsed = Date.now() - startedAtMs
        if (elapsed >= MAX_BUSY_POLL_MS) {
          currentAdapter.setState({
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

        currentAdapter.setState({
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
          const contractsPromise = loadTranslationContracts()
          // Avoid unhandled rejection if fetch aborts/fails before contractsPromise is awaited.
          void contractsPromise.catch(() => {})

          const response = await fetch(currentAdapter.pollUrl(currentId), {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          })

          if (runIdRef.current !== runId || controller.signal.aborted) {
            return "finished"
          }

          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("reader.translate.errorAiUnavailable")
            )
            if (
              runIdRef.current !== runId ||
              controller.signal.aborted ||
              currentAdapter.getState().chapterId !== currentAdapter.chapterId
            ) {
              return "finished"
            }
            const msg = formatTranslationProblem(problem)
            currentAdapter.setState({
              phase: "error",
              isRetranslating: false,
              errorCode: problem.code,
              errorMessage: msg,
              retryable:
                problem.code !== "FORBIDDEN" &&
                problem.code !== "UNAUTHENTICATED",
              announcement: msg,
            })
            currentAdapter.onError?.(problem.code)
            notify.fromProblem(problem)
            return "finished"
          }

          const raw: unknown = await response.json()
          const contracts = await contractsPromise
          if (
            runIdRef.current !== runId ||
            controller.signal.aborted ||
            currentAdapter.getState().chapterId !== currentAdapter.chapterId
          ) {
            return "finished"
          }
          const data = currentAdapter.parsePollPayload(raw, contracts)
          if (!data) {
            throw new Error("Invalid translation state payload")
          }

          const prev = currentAdapter.getState()
          const prevMap = prev.isRetranslating
            ? prev.draftParagraphs
            : prev.paragraphs

          for (const [k, text] of Object.entries(data.paragraphs)) {
            const idx = Number(k)
            if (
              !prev.isRetranslating &&
              isTtsPlayerOpen() &&
              currentAdapter.isTtsTargetActive() &&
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

          currentAdapter.setState((current) => {
            if (current.chapterId !== currentAdapter.chapterId) return {}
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
            currentAdapter.setState({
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
            currentAdapter.setState({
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
          if (
            runIdRef.current !== runId ||
            controller.signal.aborted ||
            currentAdapter.getState().chapterId !== currentAdapter.chapterId
          ) {
            return "finished"
          }
          const msg = t("errors.NETWORK")
          currentAdapter.setState({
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
    [finalizeCompleted]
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

        const currentAdapter = adapterRef.current
        const payload: TranslateRequest = {
          translationId: currentTranslationId,
          force: currentForce,
        }

        let continueAction:
          | { kind: "partial"; translationId: string; nextIndex: number }
          | { kind: "resume"; translationId: string }
          | null = null

        try {
          const contractsPromise = loadTranslationContracts()
          // Avoid unhandled rejection if fetch aborts/fails before contractsPromise is awaited.
          void contractsPromise.catch(() => {})

          const response = await fetch(currentAdapter.postUrl, {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          })

          if (runIdRef.current !== runId || controller.signal.aborted) return

          if (!response.ok) {
            const problem = await parseReaderProblem(
              response,
              t("reader.translate.errorAiUnavailable")
            )
            if (
              runIdRef.current !== runId ||
              controller.signal.aborted ||
              currentAdapter.getState().chapterId !== currentAdapter.chapterId
            ) {
              return
            }
            const msg = formatTranslationProblem(problem)
            const wasRetranslating = currentAdapter.getState().isRetranslating

            currentAdapter.setState({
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
            })
            currentAdapter.onError?.(problem.code)
            notify.fromProblem(problem)
            return
          }

          if (!response.body) {
            throw new Error("Missing NDJSON response stream")
          }

          let translationEventSchema: TranslationContractsModule["translationEventSchema"]
          try {
            ;({ translationEventSchema } = await contractsPromise)
          } catch (schemaError) {
            void response.body.cancel().catch(() => undefined)
            throw schemaError
          }

          if (
            runIdRef.current !== runId ||
            controller.signal.aborted ||
            currentAdapter.getState().chapterId !== currentAdapter.chapterId
          ) {
            void response.body.cancel().catch(() => undefined)
            return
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
                const isRetranslating = currentAdapter.getState().isRetranslating
                currentAdapter.onMeta?.({
                  translationId: event.translationId,
                  status: event.status,
                })

                if (
                  !isRetranslating &&
                  isTtsPlayerOpen() &&
                  currentAdapter.isTtsTargetActive() &&
                  Object.keys(incomingParagraphs).length > 0
                ) {
                  for (const [k, text] of Object.entries(incomingParagraphs)) {
                    const idx = Number(k)
                    if (Number.isInteger(idx) && text) {
                      ttsAppendParagraph(idx, text, "vi")
                    }
                  }
                }

                currentAdapter.setState((prev) => {
                  if (prev.chapterId !== currentAdapter.chapterId) return {}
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
                  !currentAdapter.getState().isRetranslating &&
                  isTtsPlayerOpen() &&
                  currentAdapter.isTtsTargetActive()
                ) {
                  ttsAppendParagraph(event.index, event.text, "vi")
                }
                break
              }

              case "replace": {
                bufferRef.current.replacements.set(event.index, event.text)
                scheduleBufferFlush()
                if (
                  !currentAdapter.getState().isRetranslating &&
                  isTtsPlayerOpen() &&
                  currentAdapter.isTtsTargetActive()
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
                  currentAdapter.setState({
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
                  currentAdapter.getState().isRetranslating

                currentAdapter.setState((prev) => ({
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
                currentAdapter.onError?.(event.code)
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
            const current = currentAdapter.getState()
            if (current.phase === "streaming") {
              const msg = t("reader.translate.announcePartialFailed")
              currentAdapter.setState({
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
          if (
            runIdRef.current !== runId ||
            controller.signal.aborted ||
            currentAdapter.getState().chapterId !== currentAdapter.chapterId
          ) {
            return
          }
          flushBufferedUpdates()
          const msg = t("errors.NETWORK")
          currentAdapter.setState((prev) => ({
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
      finalizeCompleted,
      flushBufferedUpdates,
      pollBusyTranslation,
      scheduleBufferFlush,
    ]
  )

  const start = React.useCallback(
    (options?: { translationId?: string | null; force?: boolean }) => {
      cancel()
      const controller = new AbortController()
      abortRef.current = controller
      const runId = ++runIdRef.current

      const currentAdapter = adapterRef.current
      const current = currentAdapter.getState()
      const force = Boolean(options?.force)
      const hasExistingDone =
        Object.keys(current.paragraphs).length > 0 && current.phase === "done"
      const retranslating = force && hasExistingDone

      currentAdapter.setState({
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

      const targetTranslationId =
        options?.translationId !== undefined
          ? options.translationId
          : force
            ? currentAdapter.defaultForceTranslationId(current.translationId)
            : current.translationId

      void executePostStream({
        translationId: targetTranslationId,
        force,
        runId,
      })
    },
    [cancel, executePostStream]
  )

  return { start, cancel }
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
  startPrivateTranslation: (options?: {
    translationId?: string | null
    force?: boolean
  }) => void
  cancelPrivateTranslation: () => void
  deletePrivateTranslation: () => Promise<boolean>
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
 * Manages streaming shared AI chapter translation via POST /api/v1/chapters/{id}/translations
 * and busy polling via GET /api/v1/translations/{id}.
 */
export function useTranslationStream({
  chapterId,
  totalParagraphs,
  initialTranslation,
}: UseTranslationStreamOptions): UseTranslationStreamResult {
  const state = useTranslationStreamStore()

  useIsomorphicLayoutEffect(() => {
    useTranslationStreamStore
      .getState()
      .initChapter(chapterId, totalParagraphs, initialTranslation)
  }, [chapterId, initialTranslation, totalParagraphs])

  const { start, cancel } = useNdjsonTranslationRunner({
    chapterId,
    postUrl: `/api/v1/chapters/${encodeURIComponent(chapterId)}/translations`,
    pollUrl: (id) => `/api/v1/translations/${encodeURIComponent(id)}`,
    parsePollPayload: (raw, contracts) => {
      const parsed = contracts.translationStateSchema.safeParse(raw)
      return parsed.success ? parsed.data : null
    },
    getState: () => useTranslationStreamStore.getState(),
    setState: (updater) => {
      useTranslationStreamStore.setState((prev) => {
        const patch = typeof updater === "function" ? updater(prev) : updater
        if (patch.announcement) clearVariantAnnouncement()
        return patch
      })
    },
    isTtsTargetActive: () =>
      usePrivateTranslationStore.getState().activeVariant === "shared",
    defaultForceTranslationId: () => null,
  })

  return {
    state,
    startTranslation: start,
    cancelTranslation: cancel,
  }
}

export interface UsePrivateTranslationStreamOptions {
  chapterId: string
  novelId: string
}

export interface UsePrivateTranslationStreamResult {
  state: PrivateChapterStreamState
  startPrivateTranslation: (options?: {
    translationId?: string | null
    force?: boolean
  }) => void
  cancelPrivateTranslation: () => void
  deletePrivateTranslation: () => Promise<boolean>
}

/**
 * Reuses the exact same NDJSON streaming, frame-batching, partial continuation,
 * and busy-polling pipeline for private translations (/api/v1/me/private-translations/[chapterId]).
 */
export function usePrivateTranslationStream({
  chapterId,
  novelId,
}: UsePrivateTranslationStreamOptions): UsePrivateTranslationStreamResult {
  const state = usePrivateTranslationStore((s) => s.currentChapter)

  const { start, cancel } = useNdjsonTranslationRunner({
    chapterId,
    postUrl: `/api/v1/me/private-translations/${encodeURIComponent(chapterId)}`,
    pollUrl: () =>
      `/api/v1/me/private-translations/${encodeURIComponent(chapterId)}`,
    parsePollPayload: (raw, contracts) => {
      if (raw === null) return null
      const parsed = contracts.privateTranslationStateSchema.safeParse(raw)
      return parsed.success ? parsed.data : null
    },
    getState: () => usePrivateTranslationStore.getState().currentChapter,
    setState: (updater) => {
      let announced = false
      usePrivateTranslationStore
        .getState()
        .patchCurrentChapter(chapterId, (prev) => {
          const patch =
            typeof updater === "function" ? updater(prev) : updater
          announced = Boolean(patch.announcement)
          return {
            ...patch,
            exists:
              prev.exists ||
              patch.phase === "streaming" ||
              patch.phase === "busy" ||
              patch.phase === "done" ||
              Boolean(patch.translationId) ||
              (patch.paragraphs
                ? Object.keys(patch.paragraphs).length > 0
                : false),
          }
        })
      if (announced) clearVariantAnnouncement()
    },
    isTtsTargetActive: () =>
      usePrivateTranslationStore.getState().activeVariant === "private",
    defaultForceTranslationId: (currentId) => currentId,
    onMeta: () => {
      usePrivateTranslationStore.getState().patchCurrentChapter(chapterId, {
        loaded: true,
        exists: true,
      })
    },
    onCompleted: () => {
      const store = usePrivateTranslationStore.getState()
      store.patchCurrentChapter(chapterId, {
        loaded: true,
        exists: true,
        serverStatus: "done",
        leaseActive: false,
      })
      store.markQuotaStale()
    },
    onError: (code) => {
      if (code === "QUOTA_EXCEEDED") {
        usePrivateTranslationStore.getState().markQuotaStale()
      }
    },
  })

  const startPrivateTranslation = React.useCallback(
    (options?: { translationId?: string | null; force?: boolean }) => {
      const store = usePrivateTranslationStore.getState()
      if (store.featureDisabled) return
      store.setActiveVariant(chapterId, novelId, "private")
      start(options)
    },
    [chapterId, novelId, start]
  )

  const deletePrivateTranslation = React.useCallback(async () => {
    cancel()
    try {
      const response = await fetch(
        `/api/v1/me/private-translations/${encodeURIComponent(chapterId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )
      if (!response.ok && response.status !== 404) {
        const problem = await parseReaderProblem(
          response,
          t("errors.INTERNAL")
        )
        notify.fromProblem(problem)
        return false
      }
      usePrivateTranslationStore.getState().clearPrivateTranslation(chapterId)
      notify.success(t("reader.variant.privateDeletedToast"))
      return true
    } catch {
      notify.fromProblem({ code: "NETWORK" })
      return false
    }
  }, [cancel, chapterId])

  return {
    state,
    startPrivateTranslation,
    cancelPrivateTranslation: cancel,
    deletePrivateTranslation,
  }
}
