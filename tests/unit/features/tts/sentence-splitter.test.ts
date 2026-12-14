import { describe, expect, it } from "vitest"

import {
  MAX_SENTENCE_CHARS,
  splitSentences,
} from "@/features/tts/sentence-splitter"

describe("splitSentences", () => {
  it("splits Vietnamese, English, and Chinese paragraphs with exact UTF-16 offsets", () => {
    const samples = [
      {
        lang: "vi" as const,
        text: "Ánh đèn sân ga nhấp nháy. Cơn mưa đêm bắt đầu rơi! Liệu chuyến tàu có đến đúng giờ?",
        minSentences: 3,
      },
      {
        lang: "en" as const,
        text: "Dr. Lin opened the door quietly. Did anyone notice? No one moved!",
        minSentences: 3,
      },
      {
        lang: "zh" as const,
        text: "夜雨落在石阶上。站台上的灯闪烁了两下！列车终于进站了吗？",
        minSentences: 3,
      },
    ]

    for (const sample of samples) {
      const segments = splitSentences(sample.text, sample.lang)
      expect(segments.length).toBeGreaterThanOrEqual(sample.minSentences)
      segments.forEach((seg, idx) => {
        expect(seg.sentenceIndex).toBe(idx)
        expect(sample.text.slice(seg.start, seg.end)).toBe(seg.text)
        expect(seg.text.length).toBeGreaterThan(0)
      })
    }
  })

  it("splits long sentences (> 200 chars) on comma boundaries while preserving exact offsets", () => {
    const longSentence =
      "Khi màn sương dày đặc phủ kín bến cảng phía nam, ánh đèn hải đăng vẫn quay đều qua từng đợt sóng lớn, người gác đèn ghi chép cẩn thận từng chuyển động của mặt nước, tiếng gió rít qua khung cửa gỗ cũ kỹ suốt nhiều giờ liền, và cuối cùng bình minh cũng ló rạng ở chân trời xa."
    expect(longSentence.length).toBeGreaterThan(MAX_SENTENCE_CHARS)

    const segments = splitSentences(longSentence, "vi")
    expect(segments.length).toBeGreaterThan(1)
    for (const seg of segments) {
      expect(seg.text.length).toBeLessThanOrEqual(MAX_SENTENCE_CHARS)
      expect(longSentence.slice(seg.start, seg.end)).toBe(seg.text)
    }
  })

  it("handles Chinese long sentences with full-width commas and empty inputs", () => {
    expect(splitSentences("", "vi")).toEqual([])
    expect(splitSentences("   \n\t ", "en")).toEqual([])

    const longZh =
      "当浓雾缓缓笼罩整座老旧的南港码头时，远处的灯塔依然按照固定的节奏旋转着光束，守塔人在笔记本上一笔一划地记录着潮汐和风向的变化，海风拍打着斑驳的木窗发出低沉的回响，漫长而又寒冷的黑夜仿佛没有尽头，直到第一缕微弱的晨光刺破厚重的云层洒在海面上。"
    const segments = splitSentences(longZh, "zh", 80)
    expect(segments.length).toBeGreaterThan(1)
    for (const seg of segments) {
      expect(seg.text.length).toBeLessThanOrEqual(80)
      expect(longZh.slice(seg.start, seg.end)).toBe(seg.text)
    }
  })
})
