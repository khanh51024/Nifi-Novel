"use client"

import * as React from "react"

export interface UseMediaSessionOptions {
  enabled: boolean
  isPlaying: boolean
  chapterHeading: string
  novelTitle: string
  coverUrl: string | null
  onPlay: () => void
  onPause: () => void
  onStop: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
}

const SESSION_ACTIONS: MediaSessionAction[] = [
  "play",
  "pause",
  "stop",
  "previoustrack",
  "nexttrack",
]

function setActionHandlerSafe(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // Some browsers throw for action names they do not support.
  }
}

export function useMediaSession({
  enabled,
  isPlaying,
  chapterHeading,
  novelTitle,
  coverUrl,
  onPlay,
  onPause,
  onStop,
  onPrevSentence,
  onNextSentence,
}: UseMediaSessionOptions): void {
  const handlersRef = React.useRef({
    onPlay,
    onPause,
    onStop,
    onPrevSentence,
    onNextSentence,
  })

  React.useEffect(() => {
    handlersRef.current = {
      onPlay,
      onPause,
      onStop,
      onPrevSentence,
      onNextSentence,
    }
  }, [onNextSentence, onPause, onPlay, onPrevSentence, onStop])

  React.useEffect(() => {
    if (
      !enabled ||
      typeof navigator === "undefined" ||
      !("mediaSession" in navigator)
    ) {
      return
    }

    try {
      if (typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: chapterHeading,
          artist: novelTitle,
          album: "Nifi Novel",
          artwork: coverUrl ? [{ src: coverUrl }] : undefined,
        })
      }
    } catch {
      // Ignore MediaMetadata errors in restricted environments.
    }

    setActionHandlerSafe("play", () => handlersRef.current.onPlay())
    setActionHandlerSafe("pause", () => handlersRef.current.onPause())
    setActionHandlerSafe("stop", () => handlersRef.current.onStop())
    // Design §5.2: Media Session prev/next controls move sentence by sentence.
    setActionHandlerSafe("previoustrack", () =>
      handlersRef.current.onPrevSentence()
    )
    setActionHandlerSafe("nexttrack", () => handlersRef.current.onNextSentence())

    return () => {
      for (const action of SESSION_ACTIONS) {
        setActionHandlerSafe(action, null)
      }
      try {
        navigator.mediaSession.playbackState = "none"
      } catch {
        // Ignore cleanup error.
      }
    }
  }, [chapterHeading, coverUrl, enabled, novelTitle])

  React.useEffect(() => {
    if (
      !enabled ||
      typeof navigator === "undefined" ||
      !("mediaSession" in navigator)
    ) {
      return
    }
    try {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused"
    } catch {
      // Ignore unsupported playbackState mutation.
    }
  }, [enabled, isPlaying])
}
