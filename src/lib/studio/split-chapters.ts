import type { ChapterImportResult } from "../contracts/studio";
import { chapterNumberSchema } from "../contracts/catalog";
import { CHAPTER_BATCH_MAX, CHAPTER_CONTENT_MAX, type ChapterDraft } from "../schemas/studio";
import { sanitizeCommentText } from "../schemas/community";

const chapterHeading = /^(?:(?:Chương|Chapter)\s+([0-9]+)|第\s*([0-9]+|[一二三四五六七八九十]{1,3})\s*章)(?:\s*[:：-]\s*(.*))?$/iu;
const hanDigits = "一二三四五六七八九";
const hanNumber = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/u;

type SplitChaptersOptions = { maxChapters?: number; maxCharsPerChapter?: number };

function parseChapterNumber(text: string): number {
  if (/^[0-9]+$/.test(text)) return Number(text);
  if (text.length === 1 && hanDigits.includes(text)) return hanDigits.indexOf(text) + 1;
  const match = hanNumber.exec(text);
  if (!match) return NaN;
  const [, tens, units] = match;
  return (tens ? hanDigits.indexOf(tens) + 1 : 1) * 10 + (units ? hanDigits.indexOf(units) + 1 : 0);
}

function limit(value: number | undefined, max: number): number {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : max;
}

export function splitChapters(text: string, options: SplitChaptersOptions = {}): ChapterImportResult {
  const maxChapters = limit(options.maxChapters, CHAPTER_BATCH_MAX);
  const maxChars = limit(options.maxCharsPerChapter, CHAPTER_CONTENT_MAX);
  const chapters: ChapterDraft[] = [];
  const warnings: string[] = [];
  let truncated = false;
  let truncatedByCount = false;
  let heading: { number: number; title: string | null } | null = null;
  let lines: string[] = [];

  function appendChapter() {
    const content = lines.join("\n").trim();
    const caption = heading ? `Chương ${heading.number}` : "Văn bản";
    if (!content) {
      if (heading) warnings.push(`${caption} trống và đã được bỏ qua.`);
      return;
    }
    if (chapters.length === maxChapters) {
      if (!truncatedByCount) warnings.push(`Chỉ nhập tối đa ${maxChapters} chương.`);
      truncated = true;
      truncatedByCount = true;
      return;
    }

    // F14 2a: không tự cắt nội dung; giữ nguyên để giao diện báo lỗi và gợi ý tách chương.
    const length = [...content].length;
    if (length > maxChars) {
      warnings.push(`${caption} dài ${length} ký tự, vượt giới hạn ${maxChars}. Hãy tách chương trước khi tạo.`);
    }
    chapters.push({
      ...heading,
      title: heading?.title ?? null,
      label: null,
      volume: null,
      content,
    });
  }

  const normalized = sanitizeCommentText(text.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").replace(/\u061c/gu, ""));
  for (const line of normalized.split("\n")) {
    const match = chapterHeading.exec(line.trim());
    const number = match ? chapterNumberSchema.safeParse(parseChapterNumber(match[1] ?? match[2])) : null;
    if (!match || !number?.success) {
      lines.push(line);
      continue;
    }

    if (heading) appendChapter();
    else if (lines.some((line) => line.trim())) warnings.push("Đã bỏ qua văn bản trước tiêu đề chương đầu tiên.");
    lines = [];
    if (truncatedByCount) break;
    const title = [...(match[3]?.trim() ?? "")];
    if (title.length > 200) {
      warnings.push(`Tiêu đề chương ${number.data} đã được cắt ở 200 ký tự.`);
      truncated = true;
    }
    heading = { number: number.data, title: title.slice(0, 200).join("").trimEnd() || null };
  }
  if (!truncatedByCount) {
    if (!heading && normalized) warnings.push("Không tìm thấy tiêu đề chương. Đã nhập văn bản thành một chương.");
    appendChapter();
  }
  return { chapters, truncated, warnings };
}
