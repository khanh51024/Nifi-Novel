import {
  hasOnlyKeys,
  isPlainRecord,
} from "@/components/common/client-validators"
import type { ReaderSettings } from "@/lib/contracts/library"

export const DEFAULT_READER_SETTINGS: Readonly<ReaderSettings> = {
  theme: "system",
  backgroundColor: "#ffffff",
  textColor: "#171717",
  fontFamily: "serif",
  fontSize: 18,
  lineHeight: 1.8,
  paragraphSpacing: 1,
  contentWidth: "medium",
  textAlign: "left",
  readingMode: "scroll",
  displayLanguage: "translation",
  indentFirstLine: false,
  keepAwake: "while-listening",
}

const READER_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  "theme",
  "backgroundColor",
  "textColor",
  "fontFamily",
  "fontSize",
  "lineHeight",
  "paragraphSpacing",
  "contentWidth",
  "textAlign",
  "readingMode",
  "displayLanguage",
  "indentFirstLine",
  "keepAwake",
])

const THEME_SET: ReadonlySet<string> = new Set([
  "system",
  "light",
  "sepia",
  "soft-blue",
  "dark",
  "oled",
  "custom",
])

const FONT_SET: ReadonlySet<string> = new Set([
  "serif",
  "sans-serif",
  "accessible",
  "system",
])

const WIDTH_SET: ReadonlySet<string> = new Set([
  "narrow",
  "medium",
  "wide",
  "full",
])

const ALIGN_SET: ReadonlySet<string> = new Set(["left", "justify"])
const MODE_SET: ReadonlySet<string> = new Set(["scroll", "paginated"])
const LANG_SET: ReadonlySet<string> = new Set([
  "translation",
  "original",
  "bilingual",
])
const AWAKE_SET: ReadonlySet<string> = new Set([
  "off",
  "while-listening",
  "always",
])
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export function parseReaderSettings(raw: unknown): ReaderSettings | null {
  if (!isPlainRecord(raw)) return null
  if (!hasOnlyKeys(raw, READER_SETTINGS_KEYS)) return null

  if (typeof raw.theme !== "string" || !THEME_SET.has(raw.theme)) return null
  if (
    typeof raw.backgroundColor !== "string" ||
    !HEX_COLOR_RE.test(raw.backgroundColor)
  ) {
    return null
  }
  if (typeof raw.textColor !== "string" || !HEX_COLOR_RE.test(raw.textColor)) {
    return null
  }
  if (typeof raw.fontFamily !== "string" || !FONT_SET.has(raw.fontFamily)) {
    return null
  }
  if (
    typeof raw.fontSize !== "number" ||
    !Number.isSafeInteger(raw.fontSize) ||
    raw.fontSize < 14 ||
    raw.fontSize > 32
  ) {
    return null
  }
  if (
    typeof raw.lineHeight !== "number" ||
    !Number.isFinite(raw.lineHeight) ||
    raw.lineHeight < 1.4 ||
    raw.lineHeight > 2.2
  ) {
    return null
  }
  if (
    typeof raw.paragraphSpacing !== "number" ||
    !Number.isFinite(raw.paragraphSpacing) ||
    raw.paragraphSpacing < 0.5 ||
    raw.paragraphSpacing > 2
  ) {
    return null
  }
  if (typeof raw.contentWidth !== "string" || !WIDTH_SET.has(raw.contentWidth)) {
    return null
  }
  if (typeof raw.textAlign !== "string" || !ALIGN_SET.has(raw.textAlign)) {
    return null
  }
  if (typeof raw.readingMode !== "string" || !MODE_SET.has(raw.readingMode)) {
    return null
  }
  if (
    typeof raw.displayLanguage !== "string" ||
    !LANG_SET.has(raw.displayLanguage)
  ) {
    return null
  }
  if (typeof raw.indentFirstLine !== "boolean") return null
  if (typeof raw.keepAwake !== "string" || !AWAKE_SET.has(raw.keepAwake)) {
    return null
  }

  return {
    theme: raw.theme as ReaderSettings["theme"],
    backgroundColor: raw.backgroundColor,
    textColor: raw.textColor,
    fontFamily: raw.fontFamily as ReaderSettings["fontFamily"],
    fontSize: raw.fontSize,
    lineHeight: raw.lineHeight,
    paragraphSpacing: raw.paragraphSpacing,
    contentWidth: raw.contentWidth as ReaderSettings["contentWidth"],
    textAlign: raw.textAlign as ReaderSettings["textAlign"],
    readingMode: raw.readingMode as ReaderSettings["readingMode"],
    displayLanguage: raw.displayLanguage as ReaderSettings["displayLanguage"],
    indentFirstLine: raw.indentFirstLine,
    keepAwake: raw.keepAwake as ReaderSettings["keepAwake"],
  }
}
