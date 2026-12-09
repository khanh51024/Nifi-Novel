"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

import {
  DEFAULT_READER_SETTINGS,
  type ReaderSettings,
} from "@/lib/contracts/library"
import { readerSettingsSchema } from "@/lib/schemas/library"

export const READER_SETTINGS_STORAGE_KEY = "nifinovel:reader-settings:v1"

const THEME_SET = new Set<ReaderSettings["theme"]>([
  "system",
  "light",
  "sepia",
  "soft-blue",
  "dark",
  "oled",
  "custom",
])
const FONT_SET = new Set<ReaderSettings["fontFamily"]>([
  "serif",
  "sans-serif",
  "accessible",
  "system",
])
const WIDTH_SET = new Set<ReaderSettings["contentWidth"]>([
  "narrow",
  "medium",
  "wide",
  "full",
])
const ALIGN_SET = new Set<ReaderSettings["textAlign"]>(["left", "justify"])
const MODE_SET = new Set<ReaderSettings["readingMode"]>(["scroll", "paginated"])
const LANG_SET = new Set<ReaderSettings["displayLanguage"]>([
  "translation",
  "original",
  "bilingual",
])
const AWAKE_SET = new Set<ReaderSettings["keepAwake"]>([
  "off",
  "while-listening",
  "always",
])
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

// Constant script string (no dynamic interpolation) so CSP can pin its SHA-256 hash in P6-02.
export const READER_INIT_SCRIPT =
  '(function(){try{var c=document.currentScript;var r=c&&c.parentElement;if(!r||!r.hasAttribute("data-reader-root"))return;var raw=window.localStorage.getItem("nifinovel:reader-settings:v1");if(!raw)return;var p=JSON.parse(raw);var s=p&&p.state&&p.state.settings&&typeof p.state.settings==="object"?p.state.settings:p;if(!s||typeof s!=="object")return;var th=["system","light","sepia","soft-blue","dark","oled","custom"];var ff=["serif","sans-serif","accessible","system"];var cw=["narrow","medium","wide","full"];var ta=["left","justify"];var dl=["translation","original","bilingual"];var hx=/^#[0-9a-f]{6}$/i;if(typeof s.theme==="string"&&th.indexOf(s.theme)!==-1){r.setAttribute("data-reader-theme",s.theme);if(s.theme==="custom"&&typeof s.backgroundColor==="string"&&hx.test(s.backgroundColor)&&typeof s.textColor==="string"&&hx.test(s.textColor)){r.style.setProperty("--reader-bg",s.backgroundColor);r.style.setProperty("--reader-fg",s.textColor);}else{r.style.removeProperty("--reader-bg");r.style.removeProperty("--reader-fg");}}if(typeof s.fontFamily==="string"&&ff.indexOf(s.fontFamily)!==-1){r.setAttribute("data-reader-font",s.fontFamily);}if(typeof s.fontSize==="number"&&isFinite(s.fontSize)){var fs=Math.min(32,Math.max(14,Math.round(s.fontSize)));r.style.setProperty("--reader-font-size",(fs/16)+"rem");}if(typeof s.lineHeight==="number"&&isFinite(s.lineHeight)){var lh=Math.min(2.2,Math.max(1.4,Math.round(s.lineHeight*10)/10));r.style.setProperty("--reader-line-height",String(lh));}if(typeof s.paragraphSpacing==="number"&&isFinite(s.paragraphSpacing)){var ps=Math.min(2,Math.max(0.5,Math.round(s.paragraphSpacing*10)/10));r.style.setProperty("--reader-p-spacing",ps+"em");}if(typeof s.contentWidth==="string"&&cw.indexOf(s.contentWidth)!==-1){r.setAttribute("data-content-width",s.contentWidth);}if(typeof s.textAlign==="string"&&ta.indexOf(s.textAlign)!==-1){r.setAttribute("data-text-align",s.textAlign);}if(typeof s.indentFirstLine==="boolean"){r.setAttribute("data-indent",s.indentFirstLine?"true":"false");}if(r.getAttribute("data-source-lang")!=="vi"&&r.getAttribute("data-has-translation")==="true"&&typeof s.displayLanguage==="string"&&dl.indexOf(s.displayLanguage)!==-1){r.setAttribute("data-display-lang",s.displayLanguage);}}catch(e){}})();'

function clampNumber(value: unknown, min: number, max: number, fallback: number, step?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const clamped = Math.min(max, Math.max(min, value))
  if (!step) return clamped
  return Number((Math.round(clamped / step) * step).toFixed(2))
}

export function sanitizeReaderSettings(raw: unknown): ReaderSettings {
  const exact = readerSettingsSchema.safeParse(raw)
  if (exact.success) return exact.data
  if (!raw || typeof raw !== "object") return { ...DEFAULT_READER_SETTINGS }

  const candidate = raw as Record<string, unknown>
  const theme = THEME_SET.has(candidate.theme as ReaderSettings["theme"])
    ? (candidate.theme as ReaderSettings["theme"])
    : DEFAULT_READER_SETTINGS.theme
  const backgroundColor =
    typeof candidate.backgroundColor === "string" &&
    HEX_COLOR_RE.test(candidate.backgroundColor)
      ? candidate.backgroundColor
      : DEFAULT_READER_SETTINGS.backgroundColor
  const textColor =
    typeof candidate.textColor === "string" &&
    HEX_COLOR_RE.test(candidate.textColor)
      ? candidate.textColor
      : DEFAULT_READER_SETTINGS.textColor
  const fontFamily = FONT_SET.has(candidate.fontFamily as ReaderSettings["fontFamily"])
    ? (candidate.fontFamily as ReaderSettings["fontFamily"])
    : DEFAULT_READER_SETTINGS.fontFamily
  const fontSize = Math.round(
    clampNumber(candidate.fontSize, 14, 32, DEFAULT_READER_SETTINGS.fontSize, 1)
  )
  const lineHeight = clampNumber(
    candidate.lineHeight,
    1.4,
    2.2,
    DEFAULT_READER_SETTINGS.lineHeight,
    0.1
  )
  const paragraphSpacing = clampNumber(
    candidate.paragraphSpacing,
    0.5,
    2,
    DEFAULT_READER_SETTINGS.paragraphSpacing,
    0.1
  )
  const contentWidth = WIDTH_SET.has(
    candidate.contentWidth as ReaderSettings["contentWidth"]
  )
    ? (candidate.contentWidth as ReaderSettings["contentWidth"])
    : DEFAULT_READER_SETTINGS.contentWidth
  const textAlign = ALIGN_SET.has(
    candidate.textAlign as ReaderSettings["textAlign"]
  )
    ? (candidate.textAlign as ReaderSettings["textAlign"])
    : DEFAULT_READER_SETTINGS.textAlign
  const readingMode = MODE_SET.has(
    candidate.readingMode as ReaderSettings["readingMode"]
  )
    ? (candidate.readingMode as ReaderSettings["readingMode"])
    : DEFAULT_READER_SETTINGS.readingMode
  const displayLanguage = LANG_SET.has(
    candidate.displayLanguage as ReaderSettings["displayLanguage"]
  )
    ? (candidate.displayLanguage as ReaderSettings["displayLanguage"])
    : DEFAULT_READER_SETTINGS.displayLanguage
  const indentFirstLine =
    typeof candidate.indentFirstLine === "boolean"
      ? candidate.indentFirstLine
      : DEFAULT_READER_SETTINGS.indentFirstLine
  const keepAwake = AWAKE_SET.has(
    candidate.keepAwake as ReaderSettings["keepAwake"]
  )
    ? (candidate.keepAwake as ReaderSettings["keepAwake"])
    : DEFAULT_READER_SETTINGS.keepAwake

  return {
    theme,
    backgroundColor,
    textColor,
    fontFamily,
    fontSize,
    lineHeight,
    paragraphSpacing,
    contentWidth,
    textAlign,
    readingMode,
    displayLanguage,
    indentFirstLine,
    keepAwake,
  }
}

export function areReaderSettingsEqual(
  a: ReaderSettings,
  b: ReaderSettings
): boolean {
  return (
    a.theme === b.theme &&
    a.backgroundColor.toLowerCase() === b.backgroundColor.toLowerCase() &&
    a.textColor.toLowerCase() === b.textColor.toLowerCase() &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.lineHeight === b.lineHeight &&
    a.paragraphSpacing === b.paragraphSpacing &&
    a.contentWidth === b.contentWidth &&
    a.textAlign === b.textAlign &&
    a.readingMode === b.readingMode &&
    a.displayLanguage === b.displayLanguage &&
    a.indentFirstLine === b.indentFirstLine &&
    a.keepAwake === b.keepAwake
  )
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4)
}

function getRelativeLuminance(hex: string): number {
  if (!HEX_COLOR_RE.test(hex)) return 0
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  )
}

export function getContrastRatio(bgHex: string, fgHex: string): number {
  const l1 = getRelativeLuminance(bgHex)
  const l2 = getRelativeLuminance(fgHex)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function applyReaderSettingsToElement(
  element: HTMLElement | null,
  settings: ReaderSettings,
  options: { isVietnameseSource: boolean; hasTranslation: boolean }
): void {
  if (!element) return

  element.setAttribute("data-reader-theme", settings.theme)
  if (settings.theme === "custom") {
    element.style.setProperty("--reader-bg", settings.backgroundColor)
    element.style.setProperty("--reader-fg", settings.textColor)
  } else {
    element.style.removeProperty("--reader-bg")
    element.style.removeProperty("--reader-fg")
  }

  element.setAttribute("data-reader-font", settings.fontFamily)
  element.style.setProperty("--reader-font-size", `${settings.fontSize / 16}rem`)
  element.style.setProperty("--reader-line-height", String(settings.lineHeight))
  element.style.setProperty(
    "--reader-p-spacing",
    `${settings.paragraphSpacing}em`
  )
  element.setAttribute("data-content-width", settings.contentWidth)
  element.setAttribute("data-text-align", settings.textAlign)
  element.setAttribute("data-indent", settings.indentFirstLine ? "true" : "false")

  const effectiveLang =
    options.isVietnameseSource || !options.hasTranslation
      ? "original"
      : settings.displayLanguage
  element.setAttribute("data-display-lang", effectiveLang)
}

interface ReaderSettingsState {
  settings: ReaderSettings
  keyboardShortcutsEnabled: boolean
  hasHydrated: boolean
  localEditVersion: number
  serverSyncedForUser: string | null
  updateSettings: (patch: Partial<ReaderSettings>) => void
  resetSettings: () => void
  setKeyboardShortcutsEnabled: (enabled: boolean) => void
  syncFromServerOnce: (userId: string, serverSettings: ReaderSettings) => void
  markHydrated: () => void
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}

export const useReaderSettingsStore = create<ReaderSettingsState>()(
  persist(
    (set, get) => ({
      settings: { ...DEFAULT_READER_SETTINGS },
      keyboardShortcutsEnabled: true,
      hasHydrated: false,
      localEditVersion: 0,
      serverSyncedForUser: null,
      updateSettings: (patch) => {
        const next = sanitizeReaderSettings({ ...get().settings, ...patch })
        set((state) => ({
          settings: next,
          localEditVersion: state.localEditVersion + 1,
        }))
      },
      resetSettings: () => {
        set((state) => ({
          settings: { ...DEFAULT_READER_SETTINGS },
          localEditVersion: state.localEditVersion + 1,
        }))
      },
      setKeyboardShortcutsEnabled: (enabled) => {
        set({ keyboardShortcutsEnabled: enabled })
      },
      syncFromServerOnce: (userId, serverSettings) => {
        const state = get()
        if (state.serverSyncedForUser === userId) return
        const sanitized = sanitizeReaderSettings(serverSettings)
        if (areReaderSettingsEqual(state.settings, sanitized)) {
          set({ serverSyncedForUser: userId })
          return
        }
        set({
          settings: sanitized,
          serverSyncedForUser: userId,
        })
      },
      markHydrated: () => {
        if (!get().hasHydrated) {
          set({ hasHydrated: true })
        }
      },
    }),
    {
      name: READER_SETTINGS_STORAGE_KEY,
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage
      ),
      partialize: (state) => ({
        settings: state.settings,
        keyboardShortcutsEnabled: state.keyboardShortcutsEnabled,
      }),
      merge: (persisted, current) => {
        if (!persisted || typeof persisted !== "object") return current
        const record = persisted as Record<string, unknown>
        return {
          ...current,
          settings: sanitizeReaderSettings(record.settings),
          keyboardShortcutsEnabled:
            typeof record.keyboardShortcutsEnabled === "boolean"
              ? record.keyboardShortcutsEnabled
              : current.keyboardShortcutsEnabled,
        }
      },
    }
  )
)
