import "server-only";

import { looksVietnamese } from "./paragraphs";
import type { PromptEntry } from "./prompt";

const marker = /^\[\[(\d+|title)\]\][\t ]*/gm;
const unsafeMarkup = /<\s*(?:\/?\s*[a-z][\w:-]*(?=[\s/>])|[!?])|(?:[a-z][\w+.-]*:\/\/|(?:mailto|javascript|data):|www\.)|\b[a-z0-9-]+\.[a-z]{2,24}(?=[/\s,.;!?)]|$)/iu;
const markdown = /```|~~~|`|!?(?:\[[^\]\n]*\])\s*(?:\(|\[)|^\s{0,3}(?:#{1,6}\s|>\s|[-+*]\s|\d+[.)]\s)|(?:\*{1,2}|_{1,2}|~~)\S[^\n]*?\S(?:\*{1,2}|_{1,2}|~~)/m;

export function parseTranslation(output: string, entries: PromptEntry[], required: string[][]): string[] | null {
  const normalized = output.normalize("NFC").replace(/\r\n?/g, "\n").trim();
  const markers = [...normalized.matchAll(marker)];
  if (markers.length !== entries.length || markers[0]?.index !== 0) return null;

  const paragraphs: string[] = [];
  for (const [i, entry] of entries.entries()) {
    const tag = markers[i];
    if (tag[1] !== String(entry.label)) return null;
    const text = normalized.slice(tag.index + tag[0].length, markers[i + 1]?.index).trim();
    if (!text || /\[\[(?:\d+|title)\]\]|[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(text) ||
      unsafeMarkup.test(text) || markdown.test(text)) return null;

    const folded = text.toLowerCase();
    const sourceLength = [...entry.text].length;
    const targetLength = [...text].length;
    if (targetLength < Math.max(1, Math.floor(sourceLength * 0.18)) || targetLength > Math.max(80, sourceLength * 8)) {
      return null;
    }
    if (/\p{Script=Han}/u.test(text)) return null;
    const accented = /[àáảãạăâèéẻẽẹêìíỉĩịòóỏõọôơùúủũụưỳýỷỹỵđ]|\p{M}/iu.test(text.normalize("NFD"));
    const retainedName = text === entry.text && /^(?:\p{Lu}[\p{L}'-]*)(?: \p{Lu}[\p{L}'-]*){0,2}$/u.test(text);
    const shortPhrase = sourceLength <= 24 && /\p{Script=Latin}/u.test(text) &&
      (accented || required[i].some((term) => folded === term.normalize("NFC").toLowerCase()) || retainedName);
    if (!looksVietnamese(text) && !shortPhrase) return null;
    if (required[i].some((term) => !folded.includes(term.normalize("NFC").toLowerCase()))) return null;
    paragraphs.push(text.replace(/[\t ]+$/gm, ""));
  }
  return paragraphs;
}
