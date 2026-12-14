import type { TtsLang } from "./tts-engine"
import type { TtsParagraphInput } from "./tts-queue"
import { useTtsStore } from "./tts-store"

export type {
  TtsBoundaryDetail,
  TtsEngine,
  TtsLang,
  TtsSpeakOptions,
  VoiceInfo,
} from "./tts-engine"
export type { TtsCursor, TtsParagraphInput } from "./tts-queue"
export type {
  CurrentSentenceSnapshot,
  TtsPlayerStatus,
} from "./tts-store"

/**
 * Appends a streamed/newly available paragraph into the active TTS queue without
 * interrupting the currently spoken sentence (used by P3-04 translation stream).
 */
export function appendParagraph(
  index: number,
  text: string,
  lang: TtsLang = "vi"
): void {
  useTtsStore.getState().appendParagraph(index, text, lang)
}

/**
 * Replaces a paragraph in the active TTS queue by original paragraph index.
 * If another paragraph is currently being spoken, playback is never cut.
 */
export function replaceParagraph(
  index: number,
  text: string,
  lang?: TtsLang
): void {
  useTtsStore.getState().replaceParagraph(index, text, lang)
}

/**
 * Replaces the full paragraph source of the TTS queue (e.g., when switching
 * between translation/original/bilingual or starting a streamed translation).
 */
export function setSource(
  paragraphs: readonly string[] | readonly TtsParagraphInput[],
  lang: TtsLang = "vi"
): void {
  useTtsStore.getState().setSource(paragraphs, lang)
}

export function isTtsPlayerOpen(): boolean {
  return useTtsStore.getState().isOpen
}
