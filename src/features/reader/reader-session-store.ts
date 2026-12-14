"use client"

import { create } from "zustand"

import type { Bookmark } from "@/lib/contracts/library"

export interface ReaderSessionPayload {
  resolved: boolean
  isAuthenticated: boolean
  userId: string | null
  canRetranslate: boolean
  bookmarks: Bookmark[]
  serverParagraphIndex: number | null
}

const EMPTY_SESSION: ReaderSessionPayload = {
  resolved: false,
  isAuthenticated: false,
  userId: null,
  canRetranslate: false,
  bookmarks: [],
  serverParagraphIndex: null,
}

interface ReaderSessionState {
  sessionsByChapter: Record<string, ReaderSessionPayload>
  setSession: (
    chapterId: string,
    next: Omit<ReaderSessionPayload, "resolved">
  ) => void
  addBookmark: (chapterId: string, bookmark: Bookmark) => void
  removeBookmark: (chapterId: string, bookmarkId: string) => void
}

export const useReaderSessionStore = create<ReaderSessionState>((set) => ({
  sessionsByChapter: {},
  setSession: (chapterId, next) =>
    set((state) => ({
      sessionsByChapter: {
        ...state.sessionsByChapter,
        [chapterId]: {
          resolved: true,
          isAuthenticated: next.isAuthenticated,
          userId: next.userId,
          canRetranslate: next.canRetranslate,
          bookmarks: next.bookmarks,
          serverParagraphIndex: next.serverParagraphIndex,
        },
      },
    })),
  addBookmark: (chapterId, bookmark) =>
    set((state) => {
      const current = state.sessionsByChapter[chapterId] ?? EMPTY_SESSION
      return {
        sessionsByChapter: {
          ...state.sessionsByChapter,
          [chapterId]: {
            ...current,
            bookmarks: [
              bookmark,
              ...current.bookmarks.filter((item) => item.id !== bookmark.id),
            ],
          },
        },
      }
    }),
  removeBookmark: (chapterId, bookmarkId) =>
    set((state) => {
      const current = state.sessionsByChapter[chapterId]
      if (!current) return state
      return {
        sessionsByChapter: {
          ...state.sessionsByChapter,
          [chapterId]: {
            ...current,
            bookmarks: current.bookmarks.filter((item) => item.id !== bookmarkId),
          },
        },
      }
    }),
}))

export function useChapterSession(chapterId: string): ReaderSessionPayload {
  return useReaderSessionStore(
    (state) => state.sessionsByChapter[chapterId] ?? EMPTY_SESSION
  )
}
