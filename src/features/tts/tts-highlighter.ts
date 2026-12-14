import type { TtsLang } from "./tts-engine"

const SENTENCE_HIGHLIGHT_NAME = "tts-sentence"
const WORD_HIGHLIGHT_NAME = "tts-word"

export interface HighlightTargetOptions {
  container: HTMLElement | null
  paragraphIndex: number
  part: "original" | "translation"
  sentenceStart: number
  sentenceEnd: number
  sentenceText: string
  lang: TtsLang
  wordOffsetInSentence?: number | null
  wordLength?: number | null
  highlightEnabled: boolean
}

export function supportsCustomHighlights(): boolean {
  return (
    typeof CSS !== "undefined" &&
    "highlights" in CSS &&
    typeof window !== "undefined" &&
    typeof window.Highlight !== "undefined"
  )
}

function findParagraphElement(
  container: HTMLElement,
  paragraphIndex: number,
  part: "original" | "translation"
): HTMLElement | null {
  const exact = container.querySelector<HTMLElement>(
    `[data-paragraph-index="${paragraphIndex}"][data-reader-part="${part}"]`
  )
  if (exact && window.getComputedStyle(exact).display !== "none") {
    return exact
  }
  const fallback = container.querySelector<HTMLElement>(
    `[data-paragraph-index="${paragraphIndex}"]`
  )
  if (fallback && window.getComputedStyle(fallback).display !== "none") {
    return fallback
  }
  return exact ?? fallback
}

function createTextRange(
  element: HTMLElement,
  startOffset: number,
  endOffset: number
): Range | null {
  if (endOffset <= startOffset || startOffset < 0) return null

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let currentOffset = 0
  let startNode: Text | null = null
  let startNodeOffset = 0
  let endNode: Text | null = null
  let endNodeOffset = 0

  while (walker.nextNode()) {
    const textNode = walker.currentNode as Text
    const len = textNode.length
    const nextOffset = currentOffset + len

    if (!startNode && startOffset <= nextOffset) {
      startNode = textNode
      startNodeOffset = Math.max(0, Math.min(len, startOffset - currentOffset))
    }

    if (endOffset <= nextOffset) {
      endNode = textNode
      endNodeOffset = Math.max(0, Math.min(len, endOffset - currentOffset))
      break
    }

    currentOffset = nextOffset
  }

  if (!startNode || !endNode) return null
  try {
    const range = document.createRange()
    range.setStart(startNode, startNodeOffset)
    range.setEnd(endNode, endNodeOffset)
    return range
  } catch {
    return null
  }
}

export function resolveWordLength(
  sentenceText: string,
  charIndex: number,
  providedLength: number | null | undefined,
  lang: TtsLang
): number {
  if (typeof providedLength === "number" && providedLength > 0) {
    return Math.min(providedLength, Math.max(0, sentenceText.length - charIndex))
  }
  if (charIndex < 0 || charIndex >= sentenceText.length) return 0

  const slice = sentenceText.slice(charIndex)
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(lang, { granularity: "word" })
    for (const seg of segmenter.segment(slice)) {
      if (seg.segment.trim().length > 0) {
        return seg.segment.length
      }
      return seg.segment.length
    }
  }

  const wordMatch = /^[\p{L}\p{N}_'-]+/u.exec(slice) ?? /^\S+/.exec(slice)
  return wordMatch ? wordMatch[0].length : 1
}

export function clearTtsHighlights(container?: HTMLElement | null): void {
  if (container) {
    const activeNodes = container.querySelectorAll<HTMLElement>(
      '[data-tts-active="true"]'
    )
    for (const node of activeNodes) {
      node.removeAttribute("data-tts-active")
    }
  } else if (typeof document !== "undefined") {
    const activeNodes = document.querySelectorAll<HTMLElement>(
      '[data-tts-active="true"]'
    )
    for (const node of activeNodes) {
      node.removeAttribute("data-tts-active")
    }
  }

  if (supportsCustomHighlights()) {
    CSS.highlights.delete(SENTENCE_HIGHLIGHT_NAME)
    CSS.highlights.delete(WORD_HIGHLIGHT_NAME)
  }
}

export function applyTtsHighlight(
  options: HighlightTargetOptions
): HTMLElement | null {
  const { container, highlightEnabled } = options
  if (!container) return null

  const activeNodes = container.querySelectorAll<HTMLElement>(
    '[data-tts-active="true"]'
  )
  const target = findParagraphElement(
    container,
    options.paragraphIndex,
    options.part
  )

  for (const node of activeNodes) {
    if (node !== target) {
      node.removeAttribute("data-tts-active")
    }
  }

  if (!highlightEnabled || !target) {
    if (!highlightEnabled && target) {
      target.removeAttribute("data-tts-active")
    }
    if (supportsCustomHighlights()) {
      CSS.highlights.delete(SENTENCE_HIGHLIGHT_NAME)
      CSS.highlights.delete(WORD_HIGHLIGHT_NAME)
    }
    return target
  }

  target.setAttribute("data-tts-active", "true")

  if (!supportsCustomHighlights()) {
    return target
  }

  const sentenceRange = createTextRange(
    target,
    options.sentenceStart,
    options.sentenceEnd
  )
  if (sentenceRange) {
    CSS.highlights.set(SENTENCE_HIGHLIGHT_NAME, new Highlight(sentenceRange))
  } else {
    CSS.highlights.delete(SENTENCE_HIGHLIGHT_NAME)
  }

  if (
    typeof options.wordOffsetInSentence === "number" &&
    options.wordOffsetInSentence >= 0
  ) {
    const wordLen = resolveWordLength(
      options.sentenceText,
      options.wordOffsetInSentence,
      options.wordLength,
      options.lang
    )
    if (wordLen > 0) {
      const wordStart = options.sentenceStart + options.wordOffsetInSentence
      const wordEnd = Math.min(options.sentenceEnd, wordStart + wordLen)
      const wordRange = createTextRange(target, wordStart, wordEnd)
      if (wordRange) {
        CSS.highlights.set(WORD_HIGHLIGHT_NAME, new Highlight(wordRange))
      } else {
        CSS.highlights.delete(WORD_HIGHLIGHT_NAME)
      }
    } else {
      CSS.highlights.delete(WORD_HIGHLIGHT_NAME)
    }
  } else {
    CSS.highlights.delete(WORD_HIGHLIGHT_NAME)
  }

  return target
}

export function scrollParagraphIntoViewIfNeeded(element: HTMLElement | null): void {
  if (!element || typeof window === "undefined") return
  const rect = element.getBoundingClientRect()
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight
  const topSafe = 96
  const bottomSafe = viewportHeight - 132

  if (rect.top >= topSafe && rect.bottom <= bottomSafe) {
    return
  }

  const reducedMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)"
  ).matches
  element.scrollIntoView({
    behavior: reducedMotion ? "auto" : "smooth",
    block: "center",
  })
}
