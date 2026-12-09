import { describe, expect, it } from "vitest";
import { splitParagraphs } from "@/lib/utils/paragraphs";

describe("splitParagraphs", () => {
  it("keeps single line breaks within each paragraph", () => {
    expect(splitParagraphs("Dòng một\nDòng hai\n\nĐoạn hai")).toEqual([
      "Dòng một\nDòng hai", "Đoạn hai",
    ]);
  });

  it("normalizes line endings and drops empty paragraphs, including whitespace-only lines", () => {
    expect(splitParagraphs("\r\n\t\r\n Đoạn một \r\n \t\r\n\r\nĐoạn hai\rĐoạn tiếp\r\n"))
      .toEqual(["Đoạn một", "Đoạn hai\nĐoạn tiếp"]);
    expect(splitParagraphs(" \n\t\r\n ")).toEqual([]);
    expect(splitParagraphs("")).toEqual([]);
  });

  it("preserves markup and user content as plain text", () => {
    expect(splitParagraphs("<script>alert(1)</script>\n\n雨")).toEqual(["<script>alert(1)</script>", "雨"]);
  });
});
