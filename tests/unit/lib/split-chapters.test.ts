import { describe, expect, it } from "vitest";
import { chapterImportResultSchema } from "@/lib/contracts/studio";
import { studioChapterListQuerySchema } from "@/lib/schemas/studio";
import { splitChapters } from "@/lib/studio/split-chapters";

describe("splitChapters", () => {
  it("recognizes Vietnamese, English and Chinese headings with suffix titles", () => {
    const result = splitChapters("Chương 1: Qua bến\nNội dung\nchapter 2 - Arrival\nText\n第 3 章：山\n山上\n第四章\n回家");
    expect(result.chapters.map(({ number, title, content }) => [number, title, content])).toEqual([
      [1, "Qua bến", "Nội dung"], [2, "Arrival", "Text"], [3, "山", "山上"], [4, null, "回家"],
    ]);
    expect(result.warnings).toEqual([]);
    expect(chapterImportResultSchema.safeParse(result).success).toBe(true);
  });

  it("normalizes CRLF and bare CR, sanitizes text and warns about the preamble", () => {
    const result = splitChapters("\uFEFFFiction\r\nChương 1\r\nDo\u0300ng\rhai\u202e\r\n");
    expect(result.chapters[0].content).toBe("Dòng\nhai");
    expect(result.warnings).toHaveLength(1);
  });

  it("supports simple Chinese numbers up to ninety-nine", () => {
    const result = splitChapters("第十章\n甲\n第十一章\n乙\n第九十九章 - 完\n丙");
    expect(result.chapters.map(({ number }) => number)).toEqual([10, 11, 99]);
  });

  it("imports text without a heading as one chapter to append", () => {
    const result = splitChapters("Chương 2 xuất hiện trong câu văn.\nNội dung còn lại.");
    expect(result.chapters).toEqual([{
      title: null, label: null, volume: null, content: "Chương 2 xuất hiện trong câu văn.\nNội dung còn lại.",
    }]);
    expect(result.warnings).toHaveLength(1);
    expect(result.truncated).toBe(false);
  });

  it("skips empty chapters and treats a blank file as empty", () => {
    const result = splitChapters("Chương 1\n\nChapter 2\nNội dung\n第3章\n");
    expect(result.chapters.map(({ number }) => number)).toEqual([2]);
    expect(result.warnings).toHaveLength(2);
    expect(splitChapters("\r\n  ")).toEqual({ chapters: [], truncated: false, warnings: [] });
  });

  it("flags oversized content by Unicode code point without cutting it, and caps the number of chapters", () => {
    const result = splitChapters("Chapter 1\n😀😀😀\nChapter 2\nAnything", { maxChapters: 1, maxCharsPerChapter: 2 });
    expect(result.chapters[0].content).toBe("😀😀😀");
    expect(result.chapters).toHaveLength(1);
    expect(result.truncated).toBe(true);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain("3 ký tự");
    expect(chapterImportResultSchema.safeParse(result).success).toBe(true);
  });

  it("cannot exceed contract limits via custom options", () => {
    const batch = Array.from({ length: 201 }, (_, index) => `Chapter ${index + 1}\nText`).join("\n");
    const result = splitChapters(batch, { maxChapters: 300 });
    expect(result.chapters).toHaveLength(200);
    expect(result.truncated).toBe(true);
    const oversized = splitChapters("a".repeat(100_001), { maxCharsPerChapter: 200_000 });
    expect(oversized.chapters[0].content).toHaveLength(100_001);
    expect(oversized.truncated).toBe(false);
    expect(oversized.warnings.some((warning) => warning.includes("100001 ký tự"))).toBe(true);
    expect(chapterImportResultSchema.safeParse(oversized).success).toBe(true);
  });

  it("accepts studio chapter list pages up to 200", () => {
    expect(studioChapterListQuerySchema.parse({ limit: "200" }).limit).toBe(200);
    expect(studioChapterListQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
    expect(studioChapterListQuerySchema.parse({}).limit).toBe(20);
  });
});
