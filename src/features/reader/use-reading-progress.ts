"use client"

import * as React from "react"

import { formatNumber, t } from "@/components/i18n/t"
import {
  clearOfflineProgressQueue,
  enqueueOfflineProgress,
} from "@/features/offline/progress-queue"
import { useChapterSession } from "@/features/reader/reader-session-store"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import type { ProgressInput, ReaderSettings } from "@/lib/contracts/library"
import { guestHistory } from "@/lib/history/guest-history"

const MEMBER_THROTTLE_MS = 15_000
const GUEST_DEBOUNCE_MS = 600

export interface UseReadingProgressOptions {
  novel: ChapterPayload["novel"]
  chapter: Pick<ChapterPayload["chapter"], "id" | "number" | "title">
  totalParagraphs: number
  containerRef: React.RefObject<HTMLElement | null>
  displayLanguage: ReaderSettings["displayLanguage"]
  contentRevision?: number
}

export interface UseReadingProgressResult {
  activeParagraphIndex: number
  percent: number
  resumedStatus: string | null
}

function getVisibleParagraphElements(
  container: HTMLElement
): Map<number, HTMLElement> {
  const byIndex = new Map<number, HTMLElement>()
  const nodes = container.querySelectorAll<HTMLElement>("[data-paragraph-index]")

  for (const node of nodes) {
    if (window.getComputedStyle(node).display === "none") continue
    const rawIndex = node.getAttribute("data-paragraph-index")
    if (rawIndex === null) continue
    const index = Number(rawIndex)
    if (!Number.isInteger(index) || index < 0) continue
    if (!byIndex.has(index)) {
      byIndex.set(index, node)
    }
  }

  return byIndex
}

function computePercent(index: number, totalParagraphs: number): number {
  if (totalParagraphs <= 0) return 0
  const raw = (index + 1) / totalParagraphs
  return Math.min(1, Math.max(0, Number(raw.toFixed(4))))
}

function isScrolledToBottom(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.innerHeight + window.scrollY >=
    document.documentElement.scrollHeight - 40
  )
}

function readRequestedParagraphFromUrl(totalParagraphs: number): number | null {
  if (typeof window === "undefined" || totalParagraphs <= 0) return null
  const params = new URLSearchParams(window.location.search)
  const rawParam = params.get("p")
  const hashMatch = window.location.hash.match(/^#p-(\d+)$/)
  const candidate = rawParam ?? hashMatch?.[1]
  if (!candidate) return null
  const parsed = Number(candidate)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= totalParagraphs) {
    return null
  }
  return parsed
}

export function useReadingProgress({
  novel,
  chapter,
  totalParagraphs,
  containerRef,
  displayLanguage,
  contentRevision = 0,
}: UseReadingProgressOptions): UseReadingProgressResult {
  const {
    resolved: sessionReadyForChapter,
    isAuthenticated,
    userId,
    serverParagraphIndex,
  } = useChapterSession(chapter.id)

  const [activeParagraphIndex, setActiveParagraphIndex] = React.useState(0)
  const [percent, setPercent] = React.useState(() =>
    computePercent(0, totalParagraphs)
  )
  const [resumedStatus, setResumedStatus] = React.useState<string | null>(null)

  const latestRef = React.useRef({ paragraphIndex: 0, percent: computePercent(0, totalParagraphs) })
  const lastMemberSentAtRef = React.useRef(0)
  const memberDirtyRef = React.useRef(false)
  const hasAttemptedResumeRef = React.useRef(false)
  const userScrolledRef = React.useRef(false)

  React.useEffect(() => {
    latestRef.current = {
      paragraphIndex: activeParagraphIndex,
      percent,
    }
  }, [activeParagraphIndex, percent])

  React.useEffect(() => {
    const onScroll = () => {
      if (window.scrollY > 24) {
        userScrolledRef.current = true
      }
      if (
        totalParagraphs > 0 &&
        window.innerHeight + window.scrollY >=
          document.documentElement.scrollHeight - 40
      ) {
        setPercent(1)
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [totalParagraphs])

  // Observe only currently visible paragraph nodes (one per paragraph index).
  React.useEffect(() => {
    const container = containerRef.current
    if (!container || totalParagraphs <= 0) return

    const visibleElements = getVisibleParagraphElements(container)
    if (visibleElements.size === 0) return

    const visibleSet = new Set<number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const raw = entry.target.getAttribute("data-paragraph-index")
          if (raw === null) continue
          const index = Number(raw)
          if (!Number.isInteger(index)) continue
          if (entry.isIntersecting) {
            visibleSet.add(index)
          } else {
            visibleSet.delete(index)
          }
        }

        if (visibleSet.size > 0) {
          const topVisible = Math.min(...visibleSet)
          setActiveParagraphIndex(topVisible)
          setPercent(
            isScrolledToBottom() ? 1 : computePercent(topVisible, totalParagraphs)
          )
        }
      },
      {
        rootMargin: "-12% 0px -35% 0px",
        threshold: [0, 0.25, 0.6],
      }
    )

    for (const element of visibleElements.values()) {
      observer.observe(element)
    }

    return () => observer.disconnect()
  }, [containerRef, totalParagraphs, displayLanguage, contentRevision])

  const buildMemberPayload = React.useCallback((): ProgressInput => {
    return {
      chapterId: chapter.id,
      paragraphIndex: latestRef.current.paragraphIndex,
      percent: latestRef.current.percent,
      clientTs: new Date().toISOString(),
    }
  }, [chapter.id])

  const writeGuestSnapshot = React.useCallback(() => {
    guestHistory.write({
      novelId: novel.id,
      chapterId: chapter.id,
      paragraphIndex: latestRef.current.paragraphIndex,
      percent: latestRef.current.percent,
      clientTs: new Date().toISOString(),
      novel: {
        id: novel.id,
        slug: novel.slug,
        title: novel.title,
        coverUrl: novel.coverUrl,
      },
      chapter: {
        number: chapter.number,
        title: chapter.title,
      },
    })
  }, [chapter.id, chapter.number, chapter.title, novel.coverUrl, novel.id, novel.slug, novel.title])

  const sendMemberProgress = React.useCallback(
    (useBeacon: boolean) => {
      const payload = buildMemberPayload()
      const url = `/api/v1/me/progress/${encodeURIComponent(novel.id)}`
      const body = JSON.stringify(payload)
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false

      lastMemberSentAtRef.current = Date.now()
      memberDirtyRef.current = false

      // sendBeacon returns true even when offline, so check navigator.onLine first.
      if (isOffline) {
        if (userId) {
          enqueueOfflineProgress(userId, {
            novelId: novel.id,
            ...payload,
          })
        }
        return
      }

      if (
        useBeacon &&
        typeof navigator !== "undefined" &&
        typeof navigator.sendBeacon === "function"
      ) {
        try {
          const blob = new Blob([body], { type: "text/plain" })
          if (navigator.sendBeacon(url, blob)) {
            return
          }
        } catch {
          // Fall through to keepalive fetch silently if sendBeacon fails.
        }
      }

      void fetch(url, {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: {
          "Content-Type": "text/plain;charset=UTF-8",
        },
        body,
      })
        .then((response) => {
          if (response.ok) return
          if (response.status === 401) {
            clearOfflineProgressQueue()
            return
          }
          if ((response.status === 429 || response.status >= 500) && userId) {
            enqueueOfflineProgress(userId, {
              novelId: novel.id,
              ...payload,
            })
          }
          // Other 4xx errors are dropped to prevent infinite retries.
        })
        .catch(() => {
          if (userId) {
            enqueueOfflineProgress(userId, {
              novelId: novel.id,
              ...payload,
            })
          }
        })
    },
    [buildMemberPayload, novel.id, userId]
  )

  // Scroll to saved / requested paragraph once session settles.
  React.useEffect(() => {
    if (!sessionReadyForChapter || hasAttemptedResumeRef.current) return
    hasAttemptedResumeRef.current = true

    if (userScrolledRef.current || totalParagraphs <= 0) return

    let targetIndex = readRequestedParagraphFromUrl(totalParagraphs)
    if (targetIndex === null) {
      if (isAuthenticated) {
        if (
          serverParagraphIndex !== null &&
          serverParagraphIndex > 0 &&
          serverParagraphIndex < totalParagraphs
        ) {
          targetIndex = serverParagraphIndex
        }
      } else {
        const guestMatch = guestHistory
          .read()
          .find(
            (item) =>
              item.novelId === novel.id && item.chapterId === chapter.id
          )
        if (
          guestMatch &&
          guestMatch.paragraphIndex > 0 &&
          guestMatch.paragraphIndex < totalParagraphs
        ) {
          targetIndex = guestMatch.paragraphIndex
        }
      }
    }

    if (targetIndex === null || targetIndex <= 0) return

    const container = containerRef.current
    if (!container) return
    const visibleElements = getVisibleParagraphElements(container)
    const targetNode = visibleElements.get(targetIndex)
    if (!targetNode) return

    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    targetNode.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    })
    setActiveParagraphIndex(targetIndex)
    setPercent(computePercent(targetIndex, totalParagraphs))
    setResumedStatus(
      t("reader.resumedLiveStatus", { number: formatNumber(targetIndex + 1) })
    )
  }, [
    chapter.id,
    containerRef,
    isAuthenticated,
    novel.id,
    serverParagraphIndex,
    sessionReadyForChapter,
    totalParagraphs,
  ])

  // Persist reading progress for guest or authenticated member.
  React.useEffect(() => {
    if (!sessionReadyForChapter) return

    if (!isAuthenticated) {
      const timer = window.setTimeout(() => {
        writeGuestSnapshot()
      }, GUEST_DEBOUNCE_MS)

      return () => window.clearTimeout(timer)
    }

    memberDirtyRef.current = true
    const elapsed = Date.now() - lastMemberSentAtRef.current
    if (lastMemberSentAtRef.current === 0 || elapsed >= MEMBER_THROTTLE_MS) {
      sendMemberProgress(false)
      return
    }

    const timer = window.setTimeout(() => {
      if (memberDirtyRef.current) {
        sendMemberProgress(false)
      }
    }, MEMBER_THROTTLE_MS - elapsed)

    return () => window.clearTimeout(timer)
  }, [
    activeParagraphIndex,
    percent,
    isAuthenticated,
    sendMemberProgress,
    sessionReadyForChapter,
    writeGuestSnapshot,
  ])

  // Flush on pagehide / visibilitychange=hidden.
  React.useEffect(() => {
    if (!sessionReadyForChapter) return

    const flushOnLeave = () => {
      if (!isAuthenticated) {
        writeGuestSnapshot()
        return
      }
      sendMemberProgress(true)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushOnLeave()
      }
    }

    window.addEventListener("pagehide", flushOnLeave)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      window.removeEventListener("pagehide", flushOnLeave)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [
    isAuthenticated,
    sendMemberProgress,
    sessionReadyForChapter,
    writeGuestSnapshot,
  ])

  return {
    activeParagraphIndex,
    percent,
    resumedStatus,
  }
}
