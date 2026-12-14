import { splitSentences, type SentenceSegment } from "./sentence-splitter"
import type { TtsLang } from "./tts-engine"

export interface TtsParagraphInput {
  index: number
  text: string
  lang?: TtsLang
}

export interface TtsQueueParagraph {
  index: number
  text: string
  lang: TtsLang
  sentences: SentenceSegment[]
}

export interface TtsCursor {
  paragraphIndex: number
  sentenceIndex: number
}

export interface TtsQueueItem {
  paragraph: TtsQueueParagraph
  sentence: SentenceSegment
  cursor: TtsCursor
  sentenceNumber: number
  totalSentences: number
  progressRatio: number
}

export interface TtsQueueReplaceResult {
  changed: boolean
  affectedCurrent: boolean
}

export class TtsQueue {
  private paragraphs: TtsQueueParagraph[] = []
  private byIndex = new Map<number, TtsQueueParagraph>()
  private cursor: TtsCursor | null = null
  private defaultLang: TtsLang = "vi"

  getDefaultLang(): TtsLang {
    return this.defaultLang
  }

  getParagraphs(): readonly TtsQueueParagraph[] {
    return this.paragraphs
  }

  getCursor(): TtsCursor | null {
    return this.cursor
  }

  isEmpty(): boolean {
    return this.getTotalSentences() === 0
  }

  getTotalSentences(): number {
    let total = 0
    for (const paragraph of this.paragraphs) {
      total += paragraph.sentences.length
    }
    return total
  }

  private findFirstSpeakableCursor(): TtsCursor | null {
    for (const paragraph of this.paragraphs) {
      if (paragraph.sentences.length > 0) {
        return { paragraphIndex: paragraph.index, sentenceIndex: 0 }
      }
    }
    return null
  }

  private findLastSpeakableCursor(): TtsCursor | null {
    for (let i = this.paragraphs.length - 1; i >= 0; i -= 1) {
      const paragraph = this.paragraphs[i]
      if (paragraph && paragraph.sentences.length > 0) {
        return {
          paragraphIndex: paragraph.index,
          sentenceIndex: paragraph.sentences.length - 1,
        }
      }
    }
    return null
  }

  private rebuildSorted() {
    this.paragraphs = [...this.byIndex.values()].sort((a, b) => a.index - b.index)
  }

  setSource(
    input: readonly string[] | readonly TtsParagraphInput[],
    lang: TtsLang = "vi",
    options?: { preserveParagraphIndex?: number | null }
  ): void {
    this.defaultLang = lang
    this.byIndex.clear()

    input.forEach((entry, idx) => {
      const item: TtsParagraphInput =
        typeof entry === "string" ? { index: idx, text: entry, lang } : entry
      const itemLang = item.lang ?? lang
      this.byIndex.set(item.index, {
        index: item.index,
        text: item.text,
        lang: itemLang,
        sentences: splitSentences(item.text, itemLang),
      })
    })

    this.rebuildSorted()

    const preferred = options?.preserveParagraphIndex
    if (typeof preferred === "number" && Number.isInteger(preferred)) {
      this.cursor = this.jumpToParagraph(preferred)
      return
    }
    this.cursor = this.findFirstSpeakableCursor()
  }

  appendParagraph(index: number, text: string, lang: TtsLang): void {
    const existing = this.byIndex.get(index)
    if (existing && existing.text === text && existing.lang === lang) {
      return
    }

    const sentences = splitSentences(text, lang)
    this.byIndex.set(index, {
      index,
      text,
      lang,
      sentences,
    })
    this.rebuildSorted()

    if (!this.cursor && sentences.length > 0) {
      this.cursor = { paragraphIndex: index, sentenceIndex: 0 }
    }
  }

  replaceParagraph(
    index: number,
    text: string,
    lang?: TtsLang
  ): TtsQueueReplaceResult {
    const existing = this.byIndex.get(index)
    if (!existing) {
      this.appendParagraph(index, text, lang ?? this.defaultLang)
      return { changed: true, affectedCurrent: false }
    }

    const nextLang = lang ?? existing.lang
    if (existing.text === text && existing.lang === nextLang) {
      return { changed: false, affectedCurrent: false }
    }

    const nextSentences = splitSentences(text, nextLang)
    this.byIndex.set(index, {
      index,
      text,
      lang: nextLang,
      sentences: nextSentences,
    })
    this.rebuildSorted()

    const affectedCurrent =
      this.cursor !== null && this.cursor.paragraphIndex === index
    if (!affectedCurrent) {
      return { changed: true, affectedCurrent: false }
    }

    if (nextSentences.length === 0) {
      this.cursor = this.findNextSpeakableParagraph(index) ?? this.findFirstSpeakableCursor()
    } else if (this.cursor) {
      this.cursor = {
        paragraphIndex: index,
        sentenceIndex: Math.min(
          this.cursor.sentenceIndex,
          nextSentences.length - 1
        ),
      }
    }

    return { changed: true, affectedCurrent: true }
  }

  private findNextSpeakableParagraph(afterIndex: number): TtsCursor | null {
    for (const paragraph of this.paragraphs) {
      if (paragraph.index > afterIndex && paragraph.sentences.length > 0) {
        return { paragraphIndex: paragraph.index, sentenceIndex: 0 }
      }
    }
    return null
  }

  private findPrevSpeakableParagraph(beforeIndex: number): TtsCursor | null {
    for (let i = this.paragraphs.length - 1; i >= 0; i -= 1) {
      const paragraph = this.paragraphs[i]
      if (
        paragraph &&
        paragraph.index < beforeIndex &&
        paragraph.sentences.length > 0
      ) {
        return {
          paragraphIndex: paragraph.index,
          sentenceIndex: paragraph.sentences.length - 1,
        }
      }
    }
    return null
  }

  getCurrentItem(): TtsQueueItem | null {
    if (!this.cursor) return null
    const paragraph = this.byIndex.get(this.cursor.paragraphIndex)
    if (!paragraph || paragraph.sentences.length === 0) return null

    const sentence = paragraph.sentences[this.cursor.sentenceIndex]
    if (!sentence) return null

    let offset = 0
    for (const p of this.paragraphs) {
      if (p.index === paragraph.index) {
        break
      }
      offset += p.sentences.length
    }

    const totalSentences = this.getTotalSentences()
    const sentenceNumber = offset + this.cursor.sentenceIndex + 1
    const progressRatio =
      totalSentences > 0 ? Math.min(1, sentenceNumber / totalSentences) : 0

    return {
      paragraph,
      sentence,
      cursor: { ...this.cursor },
      sentenceNumber,
      totalSentences,
      progressRatio,
    }
  }

  stepNext(): TtsCursor | null {
    if (!this.cursor) {
      this.cursor = this.findFirstSpeakableCursor()
      return this.cursor
    }

    const currentParagraph = this.byIndex.get(this.cursor.paragraphIndex)
    if (
      currentParagraph &&
      this.cursor.sentenceIndex + 1 < currentParagraph.sentences.length
    ) {
      this.cursor = {
        paragraphIndex: currentParagraph.index,
        sentenceIndex: this.cursor.sentenceIndex + 1,
      }
      return this.cursor
    }

    const nextParaCursor = this.findNextSpeakableParagraph(
      this.cursor.paragraphIndex
    )
    this.cursor = nextParaCursor
    return this.cursor
  }

  stepPrev(): TtsCursor | null {
    if (!this.cursor) {
      this.cursor = this.findLastSpeakableCursor()
      return this.cursor
    }

    if (this.cursor.sentenceIndex > 0) {
      this.cursor = {
        paragraphIndex: this.cursor.paragraphIndex,
        sentenceIndex: this.cursor.sentenceIndex - 1,
      }
      return this.cursor
    }

    const prevParaCursor = this.findPrevSpeakableParagraph(
      this.cursor.paragraphIndex
    )
    if (prevParaCursor) {
      this.cursor = prevParaCursor
      return this.cursor
    }

    return this.cursor
  }

  jumpToParagraph(paragraphIndex: number): TtsCursor | null {
    const exact = this.byIndex.get(paragraphIndex)
    if (exact && exact.sentences.length > 0) {
      this.cursor = { paragraphIndex, sentenceIndex: 0 }
      return this.cursor
    }

    const next = this.findNextSpeakableParagraph(paragraphIndex)
    if (next) {
      this.cursor = next
      return this.cursor
    }

    const fallback = this.findLastSpeakableCursor()
    this.cursor = fallback
    return this.cursor
  }

  setCursor(cursor: TtsCursor | null): void {
    if (!cursor) {
      this.cursor = null
      return
    }
    const paragraph = this.byIndex.get(cursor.paragraphIndex)
    if (!paragraph || paragraph.sentences.length === 0) {
      this.cursor = this.jumpToParagraph(cursor.paragraphIndex)
      return
    }
    this.cursor = {
      paragraphIndex: cursor.paragraphIndex,
      sentenceIndex: Math.max(
        0,
        Math.min(cursor.sentenceIndex, paragraph.sentences.length - 1)
      ),
    }
  }
}
