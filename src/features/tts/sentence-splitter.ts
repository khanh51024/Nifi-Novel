import type { TtsLang } from "./tts-engine"

export const MAX_SENTENCE_CHARS = 200

export interface SentenceSegment {
  text: string
  start: number
  end: number
  sentenceIndex: number
}

const CLAUSE_BREAK_RE = /[,，、;；:：]/
const WHITESPACE_RE = /\s/

function trimSpan(
  source: string,
  rawStart: number,
  rawEnd: number
): { start: number; end: number; text: string } | null {
  let start = rawStart
  let end = rawEnd
  while (start < end && WHITESPACE_RE.test(source[start] ?? "")) {
    start += 1
  }
  while (end > start && WHITESPACE_RE.test(source[end - 1] ?? "")) {
    end -= 1
  }
  if (start >= end) return null
  return { start, end, text: source.slice(start, end) }
}

function splitLongSpan(
  source: string,
  spanStart: number,
  spanEnd: number,
  maxChars: number
): Array<{ start: number; end: number; text: string }> {
  if (spanEnd - spanStart <= maxChars) {
    const trimmed = trimSpan(source, spanStart, spanEnd)
    return trimmed ? [trimmed] : []
  }

  // First collect comma/clause break points inside [spanStart, spanEnd).
  const clauseBoundaries: number[] = []
  for (let i = spanStart; i < spanEnd; i += 1) {
    if (CLAUSE_BREAK_RE.test(source[i] ?? "")) {
      clauseBoundaries.push(i + 1)
    }
  }
  clauseBoundaries.push(spanEnd)

  const results: Array<{ start: number; end: number; text: string }> = []
  let cursor = spanStart

  const emitChunk = (chunkStart: number, chunkEnd: number) => {
    let pos = chunkStart
    while (pos < chunkEnd) {
      const remaining = chunkEnd - pos
      if (remaining <= maxChars) {
        const trimmed = trimSpan(source, pos, chunkEnd)
        if (trimmed) results.push(trimmed)
        break
      }

      // Split at the last whitespace before maxChars if available; otherwise hard split.
      const limit = pos + maxChars
      let splitAt = -1
      for (let j = limit; j > pos + Math.floor(maxChars * 0.4); j -= 1) {
        if (WHITESPACE_RE.test(source[j] ?? "")) {
          splitAt = j
          break
        }
      }
      if (splitAt === -1) {
        splitAt = limit
      }

      const trimmed = trimSpan(source, pos, splitAt)
      if (trimmed) results.push(trimmed)
      pos = splitAt
      while (pos < chunkEnd && WHITESPACE_RE.test(source[pos] ?? "")) {
        pos += 1
      }
    }
  }

  let groupEnd = cursor
  for (const boundary of clauseBoundaries) {
    const trimmedCandidate = trimSpan(source, cursor, boundary)
    if (!trimmedCandidate) {
      cursor = boundary
      groupEnd = boundary
      continue
    }

    if (trimmedCandidate.end - trimmedCandidate.start <= maxChars) {
      groupEnd = boundary
      continue
    }

    if (groupEnd > cursor) {
      emitChunk(cursor, groupEnd)
      cursor = groupEnd
    }

    if (boundary - cursor <= maxChars) {
      groupEnd = boundary
    } else {
      emitChunk(cursor, boundary)
      cursor = boundary
      groupEnd = boundary
    }
  }

  if (groupEnd > cursor) {
    emitChunk(cursor, groupEnd)
  }

  return results
}

function segmentRawSentences(
  paragraph: string,
  lang: TtsLang | string
): Array<{ start: number; end: number }> {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(lang, { granularity: "sentence" })
    const segments: Array<{ start: number; end: number }> = []
    for (const part of segmenter.segment(paragraph)) {
      const start = part.index
      const end = start + part.segment.length
      if (end > start) {
        segments.push({ start, end })
      }
    }
    return segments
  }

  // Fallback for environments without Intl.Segmenter.
  const segments: Array<{ start: number; end: number }> = []
  const sentenceEndRe = /[.!?。！？]+["'”’»)]*(?:\s+|$)/g
  let lastIndex = 0
  for (const match of paragraph.matchAll(sentenceEndRe)) {
    const matchStart = match.index ?? 0
    const end = matchStart + match[0].length
    if (end > lastIndex) {
      segments.push({ start: lastIndex, end })
      lastIndex = end
    }
  }
  if (lastIndex < paragraph.length) {
    segments.push({ start: lastIndex, end: paragraph.length })
  }
  return segments
}

/**
 * Splits a paragraph into speakable sentences using Intl.Segmenter (`granularity: "sentence"`),
 * splitting sentences longer than `maxChars` (~200) on clause/comma boundaries while
 * preserving exact UTF-16 offsets `[start, end)` into `paragraph`.
 */
export function splitSentences(
  paragraph: string,
  lang: TtsLang | string = "vi",
  maxChars: number = MAX_SENTENCE_CHARS
): SentenceSegment[] {
  if (!paragraph || paragraph.trim().length === 0) {
    return []
  }

  const rawSentences = segmentRawSentences(paragraph, lang)
  const segments: SentenceSegment[] = []

  for (const raw of rawSentences) {
    const trimmed = trimSpan(paragraph, raw.start, raw.end)
    if (!trimmed) continue

    const parts = splitLongSpan(paragraph, trimmed.start, trimmed.end, maxChars)
    for (const part of parts) {
      segments.push({
        text: part.text,
        start: part.start,
        end: part.end,
        sentenceIndex: segments.length,
      })
    }
  }

  return segments
}
