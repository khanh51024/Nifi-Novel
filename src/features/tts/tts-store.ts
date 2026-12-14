"use client"

import { create } from "zustand"

import type { TtsLang } from "./tts-engine"
import {
  TtsQueue,
  type TtsCursor,
  type TtsParagraphInput,
} from "./tts-queue"

export type TtsPlayerStatus =
  | "idle"
  | "playing"
  | "paused"
  | "blocked"
  | "ended"
  | "error"

export interface CurrentSentenceSnapshot {
  paragraphIndex: number
  sentenceIndex: number
  text: string
  start: number
  end: number
  lang: TtsLang
  sentenceNumber: number
  totalSentences: number
  progressRatio: number
}

export interface PendingAutoStart {
  novelSlug: string
  chapterNumber: number
}

export interface WordBoundarySnapshot {
  charIndex: number
  charLength?: number
}

interface TtsStoreState {
  isOpen: boolean
  activeChapterId: string | null
  activePart: "original" | "translation"
  status: TtsPlayerStatus
  startedFromAutoNext: boolean
  playbackSeq: number
  queueRevision: number
  lastReplacedParagraphIndex: number | null
  cursor: TtsCursor | null
  currentSentence: CurrentSentenceSnapshot | null
  wordBoundary: WordBoundarySnapshot | null
  pendingAutoStart: PendingAutoStart | null
  sleepDeadlineMs: number | null

  openForChapter: (options: {
    chapterId: string
    paragraphs: readonly TtsParagraphInput[]
    defaultLang: TtsLang
    activePart: "original" | "translation"
    startParagraphIndex?: number
    startedFromAutoNext?: boolean
  }) => void
  closePlayer: () => void
  deactivateChapter: (chapterId: string) => void
  setStatus: (status: TtsPlayerStatus) => void
  playFromCurrent: () => void
  pausePlayback: () => void
  stepNext: () => boolean
  stepPrev: () => void
  jumpToParagraph: (paragraphIndex: number, autoPlay?: boolean) => void
  setWordBoundary: (boundary: WordBoundarySnapshot | null) => void
  setSleepDeadlineMs: (deadlineMs: number | null) => void
  scheduleAutoNext: (novelSlug: string, chapterNumber: number) => void
  hasPendingAutoStart: (novelSlug: string, chapterNumber: number) => boolean
  clearPendingAutoStart: (novelSlug: string, chapterNumber: number) => void
  consumePendingAutoStart: (
    novelSlug: string,
    chapterNumber: number
  ) => boolean
  setSource: (
    paragraphs: readonly string[] | readonly TtsParagraphInput[],
    lang?: TtsLang,
    activePart?: "original" | "translation"
  ) => void
  appendParagraph: (index: number, text: string, lang: TtsLang) => void
  replaceParagraph: (index: number, text: string, lang?: TtsLang) => void
}

const sharedQueue = new TtsQueue()

function readCurrentSnapshot(): {
  cursor: TtsCursor | null
  currentSentence: CurrentSentenceSnapshot | null
} {
  const item = sharedQueue.getCurrentItem()
  if (!item) {
    return { cursor: sharedQueue.getCursor(), currentSentence: null }
  }
  return {
    cursor: { ...item.cursor },
    currentSentence: {
      paragraphIndex: item.paragraph.index,
      sentenceIndex: item.cursor.sentenceIndex,
      text: item.sentence.text,
      start: item.sentence.start,
      end: item.sentence.end,
      lang: item.paragraph.lang,
      sentenceNumber: item.sentenceNumber,
      totalSentences: item.totalSentences,
      progressRatio: item.progressRatio,
    },
  }
}

export const useTtsStore = create<TtsStoreState>((set, get) => ({
  isOpen: false,
  activeChapterId: null,
  activePart: "translation",
  status: "idle",
  startedFromAutoNext: false,
  playbackSeq: 0,
  queueRevision: 0,
  lastReplacedParagraphIndex: null,
  cursor: null,
  currentSentence: null,
  wordBoundary: null,
  pendingAutoStart: null,
  sleepDeadlineMs: null,

  openForChapter: ({
    chapterId,
    paragraphs,
    defaultLang,
    activePart,
    startParagraphIndex,
    startedFromAutoNext = false,
  }) => {
    sharedQueue.setSource(paragraphs, defaultLang, {
      preserveParagraphIndex: startParagraphIndex ?? 0,
    })
    const snapshot = readCurrentSnapshot()
    const hasSpeakable = snapshot.currentSentence !== null

    set((state) => ({
      isOpen: true,
      activeChapterId: chapterId,
      activePart,
      status: hasSpeakable ? "playing" : "idle",
      startedFromAutoNext,
      playbackSeq: state.playbackSeq + 1,
      queueRevision: state.queueRevision + 1,
      lastReplacedParagraphIndex: null,
      wordBoundary: null,
      ...snapshot,
    }))
  },

  closePlayer: () => {
    sharedQueue.setSource([], "vi")
    set((state) => ({
      isOpen: false,
      activeChapterId: null,
      status: "idle",
      startedFromAutoNext: false,
      playbackSeq: state.playbackSeq + 1,
      cursor: null,
      currentSentence: null,
      wordBoundary: null,
      pendingAutoStart: null,
      sleepDeadlineMs: null,
    }))
  },

  deactivateChapter: (chapterId) => {
    const state = get()
    if (state.activeChapterId !== chapterId) return
    sharedQueue.setSource([], "vi")
    set((prev) => ({
      isOpen: false,
      activeChapterId: null,
      status: "idle",
      startedFromAutoNext: false,
      playbackSeq: prev.playbackSeq + 1,
      cursor: null,
      currentSentence: null,
      wordBoundary: null,
      sleepDeadlineMs: null,
    }))
  },

  setStatus: (status) => {
    set({
      status,
      ...(status !== "playing" ? { wordBoundary: null } : {}),
    })
  },

  playFromCurrent: () => {
    const state = get()
    if (!state.currentSentence) return
    set((prev) => ({
      status: "playing",
      startedFromAutoNext: false,
      playbackSeq: prev.playbackSeq + 1,
      wordBoundary: null,
    }))
  },

  pausePlayback: () => {
    set((prev) => ({
      status: "paused",
      startedFromAutoNext: false,
      playbackSeq: prev.playbackSeq + 1,
      wordBoundary: null,
    }))
  },

  stepNext: () => {
    const nextCursor = sharedQueue.stepNext()
    if (!nextCursor) {
      set({
        status: "ended",
        wordBoundary: null,
      })
      return false
    }
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      wordBoundary: null,
      startedFromAutoNext: false,
      playbackSeq: prev.playbackSeq + 1,
    }))
    return true
  },

  stepPrev: () => {
    sharedQueue.stepPrev()
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      wordBoundary: null,
      startedFromAutoNext: false,
      status: prev.status === "ended" ? "paused" : prev.status,
      playbackSeq: prev.playbackSeq + 1,
    }))
  },

  jumpToParagraph: (paragraphIndex, autoPlay = true) => {
    const target = sharedQueue.jumpToParagraph(paragraphIndex)
    if (!target) return
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      wordBoundary: null,
      startedFromAutoNext: false,
      status: autoPlay ? "playing" : prev.status === "ended" ? "paused" : prev.status,
      playbackSeq: prev.playbackSeq + 1,
    }))
  },

  setWordBoundary: (wordBoundary) => {
    set({ wordBoundary })
  },

  setSleepDeadlineMs: (sleepDeadlineMs) => {
    set({ sleepDeadlineMs })
  },

  scheduleAutoNext: (novelSlug, chapterNumber) => {
    set({
      pendingAutoStart: { novelSlug, chapterNumber },
    })
  },

  hasPendingAutoStart: (novelSlug, chapterNumber) => {
    const pending = get().pendingAutoStart
    return (
      pending !== null &&
      pending.novelSlug === novelSlug &&
      pending.chapterNumber === chapterNumber
    )
  },

  clearPendingAutoStart: (novelSlug, chapterNumber) => {
    const pending = get().pendingAutoStart
    if (
      pending &&
      pending.novelSlug === novelSlug &&
      pending.chapterNumber === chapterNumber
    ) {
      set({ pendingAutoStart: null })
    }
  },

  consumePendingAutoStart: (novelSlug, chapterNumber) => {
    const pending = get().pendingAutoStart
    if (
      !pending ||
      pending.novelSlug !== novelSlug ||
      pending.chapterNumber !== chapterNumber
    ) {
      return false
    }
    set({ pendingAutoStart: null })
    return true
  },

  setSource: (paragraphs, lang = "vi", activePart) => {
    const prevCursor = get().cursor
    sharedQueue.setSource(paragraphs, lang, {
      preserveParagraphIndex: prevCursor?.paragraphIndex ?? 0,
    })
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      activePart: activePart ?? prev.activePart,
      queueRevision: prev.queueRevision + 1,
      lastReplacedParagraphIndex: null,
      wordBoundary: null,
      ...(prev.status === "playing" ? { playbackSeq: prev.playbackSeq + 1 } : {}),
    }))
  },

  appendParagraph: (index, text, lang) => {
    sharedQueue.appendParagraph(index, text, lang)
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      queueRevision: prev.queueRevision + 1,
    }))
  },

  replaceParagraph: (index, text, lang) => {
    const result = sharedQueue.replaceParagraph(index, text, lang)
    if (!result.changed) return
    const snapshot = readCurrentSnapshot()
    set((prev) => ({
      ...snapshot,
      queueRevision: prev.queueRevision + 1,
      lastReplacedParagraphIndex: index,
      ...(result.affectedCurrent && prev.status === "playing"
        ? { playbackSeq: prev.playbackSeq + 1, wordBoundary: null }
        : {}),
    }))
  },
}))
