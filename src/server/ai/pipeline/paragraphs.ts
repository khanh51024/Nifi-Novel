import "server-only";

export type SourceLanguage = "en" | "zh";
export type SourceParagraph = { index: number; text: string; copy: boolean };

const han = /\p{Script=Han}/u;
const vietnameseLetters = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu;
const vietnameseWords = /\b(?:anh|ban|cho|co|cua|da|dang|day|den|duoc|em|gi|hien|hoa|khong|lam|mot|nguoi|nhung|noi|roi|rat|sau|the|toi|trong|tu|va|viet|voi)\b/gi;

export function looksVietnamese(text: string): boolean {
  if (!/\p{L}/u.test(text) || han.test(text)) return false;
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d");
  const count = new Set(words.toLowerCase().match(vietnameseWords)).size;
  return (vietnameseLetters.test(text) && count > 0) || count >= 3;
}

let chineseConverter: Promise<(text: string) => string> | undefined;

export async function sourceNormalizer(language: SourceLanguage): Promise<(text: string) => string> {
  if (language === "en") return (text) => text.normalize("NFC");
  // Always run t2s for zh, including mixed-script text. The dictionary leaves simplified text intact.
  chineseConverter ??= import("opencc-js/t2cn").then(({ Converter }) => Converter({ from: "t", to: "cn" }));
  const convert = await chineseConverter;
  return (text) => convert(text.normalize("NFC"));
}

export function prepareParagraphs(paragraphs: string[], normalize: (text: string) => string): SourceParagraph[] {
  return paragraphs.map((original, index) => {
    const nfc = original.normalize("NFC");
    const copy = !/\p{L}/u.test(nfc) || looksVietnamese(nfc);
    return { index, text: copy ? nfc : normalize(nfc), copy };
  });
}

const targets = [800, 1500, 2200, 3000];
const maxPerRequest = 8;

export function planBlocks(paragraphs: SourceParagraph[], start: number): SourceParagraph[][] {
  const blocks: SourceParagraph[][] = [];
  let block: SourceParagraph[] = [];
  let size = 0;
  let total = 0;
  for (const paragraph of paragraphs.slice(start, start + maxPerRequest)) {
    const length = [...paragraph.text].length;
    if (total + length > 24_000 && (blocks.length || block.length)) break;
    if (block.length && (size + length > targets[Math.min(blocks.length, targets.length - 1)] ||
      (blocks.length === 0 && block.length === 3))) {
      blocks.push(block);
      block = [];
      size = 0;
    }
    block.push(paragraph);
    size += length;
    total += length;
  }
  if (block.length) blocks.push(block);
  return blocks;
}

export function splitLongParagraph(text: string, language: SourceLanguage): string[] {
  const limit = 3000;
  if ([...text].length <= limit) return [text];
  const sentences = new Intl.Segmenter(language, { granularity: "sentence" });
  const words = new Intl.Segmenter(language, { granularity: "word" });
  function* candidates() {
    for (const { segment } of sentences.segment(text)) {
      if ([...segment].length <= limit) {
        yield segment;
        continue;
      }
      // An unpunctuated run still has to fit within one provider request.
      for (const { segment: word } of words.segment(segment)) {
        const chars = [...word];
        for (let i = 0; i < chars.length; i += limit) yield chars.slice(i, i + limit).join("");
      }
    }
  }
  const groups: string[] = [];
  let current = "";
  let size = 0;
  for (const segment of candidates()) {
    const length = [...segment].length;
    if (current && size + length > limit) {
      if (current.trim()) groups.push(current.trim());
      current = "";
      size = 0;
    }
    current += segment;
    size += length;
  }
  if (current.trim()) groups.push(current.trim());
  return groups;
}
