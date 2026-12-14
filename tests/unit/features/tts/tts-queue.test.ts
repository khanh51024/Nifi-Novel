import { describe, expect, it } from "vitest"

import { TtsQueue } from "@/features/tts/tts-queue"

describe("TtsQueue", () => {
  it("steps through sentences and paragraphs forwards and backwards", () => {
    const queue = new TtsQueue()
    queue.setSource(["Câu một. Câu hai.", "   ", "Đoạn cuối."], "vi")

    expect(queue.getTotalSentences()).toBe(3)
    expect(queue.getCurrentItem()?.sentence.text).toBe("Câu một.")
    expect(queue.getCurrentItem()?.cursor).toEqual({
      paragraphIndex: 0,
      sentenceIndex: 0,
    })

    expect(queue.stepNext()).toEqual({ paragraphIndex: 0, sentenceIndex: 1 })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Câu hai.")

    // Skips empty paragraph index 1 and moves directly to paragraph 2.
    expect(queue.stepNext()).toEqual({ paragraphIndex: 2, sentenceIndex: 0 })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Đoạn cuối.")

    expect(queue.stepNext()).toBeNull()

    queue.setCursor({ paragraphIndex: 2, sentenceIndex: 0 })
    expect(queue.stepPrev()).toEqual({ paragraphIndex: 0, sentenceIndex: 1 })
    expect(queue.stepPrev()).toEqual({ paragraphIndex: 0, sentenceIndex: 0 })
  })

  it("appends streamed paragraphs in index order without cutting the active sentence", () => {
    const queue = new TtsQueue()
    queue.setSource([{ index: 0, text: "Đoạn mở đầu. Câu kế.", lang: "vi" }], "vi")
    queue.stepNext()
    const beforeAppend = queue.getCurrentItem()
    expect(beforeAppend?.cursor).toEqual({ paragraphIndex: 0, sentenceIndex: 1 })

    // Append out-of-order chunks 2 then 1.
    queue.appendParagraph(2, "Đoạn thứ ba.", "vi")
    queue.appendParagraph(1, "Đoạn thứ hai.", "vi")

    const afterAppend = queue.getCurrentItem()
    expect(afterAppend?.cursor).toEqual({ paragraphIndex: 0, sentenceIndex: 1 })
    expect(afterAppend?.sentence.text).toBe("Câu kế.")

    expect(queue.stepNext()).toEqual({ paragraphIndex: 1, sentenceIndex: 0 })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Đoạn thứ hai.")
    expect(queue.stepNext()).toEqual({ paragraphIndex: 2, sentenceIndex: 0 })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Đoạn thứ ba.")
  })

  it("does not interrupt active sentence when replacing another paragraph", () => {
    const queue = new TtsQueue()
    queue.setSource(
      ["Đoạn đầu. Câu hai của đoạn đầu.", "Đoạn hai cũ."],
      "vi"
    )
    queue.stepNext()
    const current = queue.getCurrentItem()
    expect(current?.cursor).toEqual({ paragraphIndex: 0, sentenceIndex: 1 })

    const otherResult = queue.replaceParagraph(1, "Đoạn hai đã sửa mới.")
    expect(otherResult).toEqual({ changed: true, affectedCurrent: false })
    expect(queue.getCurrentItem()?.cursor).toEqual({
      paragraphIndex: 0,
      sentenceIndex: 1,
    })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Câu hai của đoạn đầu.")

    const sameTextResult = queue.replaceParagraph(1, "Đoạn hai đã sửa mới.")
    expect(sameTextResult).toEqual({ changed: false, affectedCurrent: false })

    const activeResult = queue.replaceParagraph(0, "Đoạn đầu sửa ngắn lại.")
    expect(activeResult).toEqual({ changed: true, affectedCurrent: true })
    expect(queue.getCurrentItem()?.cursor).toEqual({
      paragraphIndex: 0,
      sentenceIndex: 0,
    })
    expect(queue.getCurrentItem()?.sentence.text).toBe("Đoạn đầu sửa ngắn lại.")
  })
})
