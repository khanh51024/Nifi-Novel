import type { TtsEngine, TtsLang, TtsSpeakOptions, VoiceInfo } from "./tts-engine"

export type VoiceSelectionReason =
  | "ok"
  | "no_voices_for_lang"
  | "offline_only_blocked"

export interface VoiceSelectionResult {
  voice: VoiceInfo | null
  reason: VoiceSelectionReason
}

export class TtsSynthesisError extends Error {
  readonly code: string

  constructor(code: string) {
    super(`Speech synthesis failed: ${code}`)
    this.name = "TtsSynthesisError"
    this.code = code
  }
}

export function isWebSpeechSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.speechSynthesis?.getVoices === "function" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  )
}

function normalizeLangTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/_/g, "-")
}

export function matchesVoiceLang(voiceLang: string, targetLang: string): boolean {
  const normalizedTarget = normalizeLangTag(targetLang)
  if (!normalizedTarget) return true
  const normalizedVoice = normalizeLangTag(voiceLang)
  return (
    normalizedVoice === normalizedTarget ||
    normalizedVoice.startsWith(`${normalizedTarget}-`)
  )
}

export function toVoiceInfo(voice: SpeechSynthesisVoice): VoiceInfo {
  const voiceURI = voice.voiceURI || `${voice.name}::${voice.lang}`
  return {
    id: voiceURI,
    voiceURI,
    name: voice.name || voiceURI,
    lang: voice.lang,
    localService: Boolean(voice.localService),
    isDefault: Boolean(voice.default),
  }
}

export function sortVoicesForDisplay(voices: VoiceInfo[]): VoiceInfo[] {
  return [...voices].sort((a, b) => {
    if (a.localService !== b.localService) {
      return a.localService ? -1 : 1
    }
    if (a.isDefault !== b.isDefault) {
      return a.isDefault ? -1 : 1
    }
    return a.name.localeCompare(b.name, "vi")
  })
}

export function selectPreferredVoice(
  voices: readonly VoiceInfo[],
  options: {
    lang: TtsLang | string
    preferredVoiceURI: string | null
    offlineOnly: boolean
  }
): VoiceSelectionResult {
  const matching = voices.filter((voice) =>
    matchesVoiceLang(voice.lang, options.lang)
  )
  if (matching.length === 0) {
    return { voice: null, reason: "no_voices_for_lang" }
  }

  const pool = options.offlineOnly
    ? matching.filter((voice) => voice.localService)
    : matching

  if (pool.length === 0) {
    return { voice: null, reason: "offline_only_blocked" }
  }

  if (options.preferredVoiceURI) {
    const preferred = pool.find(
      (voice) =>
        voice.voiceURI === options.preferredVoiceURI ||
        voice.id === options.preferredVoiceURI
    )
    if (preferred) {
      return { voice: preferred, reason: "ok" }
    }
  }

  const localFirst = pool.find((voice) => voice.localService)
  if (localFirst) {
    return { voice: localFirst, reason: "ok" }
  }

  return { voice: pool[0] ?? null, reason: "ok" }
}

const VOICES_WAIT_TIMEOUT_MS = 700

export class WebSpeechEngine implements TtsEngine {
  private utteranceCounter = 0
  private activeUtterance: SpeechSynthesisUtterance | null = null
  private cancelledIds = new Set<number>()
  private activeId: number | null = null

  private readRawVoices(): SpeechSynthesisVoice[] {
    if (!isWebSpeechSupported()) return []
    try {
      return window.speechSynthesis.getVoices() ?? []
    } catch {
      return []
    }
  }

  async waitForVoices(timeoutMs: number = VOICES_WAIT_TIMEOUT_MS): Promise<VoiceInfo[]> {
    const immediate = this.readRawVoices()
    if (immediate.length > 0 || !isWebSpeechSupported()) {
      return sortVoicesForDisplay(immediate.map(toVoiceInfo))
    }

    const synth = window.speechSynthesis
    return new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (typeof synth.removeEventListener === "function") {
          synth.removeEventListener("voiceschanged", handleChange)
        }
        resolve(sortVoicesForDisplay(this.readRawVoices().map(toVoiceInfo)))
      }

      const handleChange = () => {
        if (this.readRawVoices().length > 0) {
          finish()
        }
      }

      if (typeof synth.addEventListener === "function") {
        synth.addEventListener("voiceschanged", handleChange)
      }
      const timer = window.setTimeout(finish, timeoutMs)
    })
  }

  async listVoices(lang: string): Promise<VoiceInfo[]> {
    const all = await this.waitForVoices()
    if (!lang) return all
    return all.filter((voice) => matchesVoiceLang(voice.lang, lang))
  }

  subscribeVoicesChanged(listener: (voices: VoiceInfo[]) => void): () => void {
    if (!isWebSpeechSupported()) return () => {}
    const synth = window.speechSynthesis
    const handleChange = () => {
      listener(sortVoicesForDisplay(this.readRawVoices().map(toVoiceInfo)))
    }
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", handleChange)
      return () => synth.removeEventListener("voiceschanged", handleChange)
    }
    const previous = synth.onvoiceschanged
    synth.onvoiceschanged = function (event) {
      if (typeof previous === "function") {
        previous.call(synth, event)
      }
      handleChange()
    }
    return () => {
      if (synth.onvoiceschanged) {
        synth.onvoiceschanged = previous ?? null
      }
    }
  }

  speak(sentence: string, opts: TtsSpeakOptions): Promise<void> {
    if (!isWebSpeechSupported()) {
      return Promise.reject(new TtsSynthesisError("unsupported"))
    }

    const utteranceId = ++this.utteranceCounter
    this.activeId = utteranceId

    const synth = window.speechSynthesis
    const UtteranceCtor = window.SpeechSynthesisUtterance
    const utterance = new UtteranceCtor(sentence)
    this.activeUtterance = utterance

    utterance.rate = Math.min(2, Math.max(0.5, opts.rate))
    utterance.pitch = Math.min(2, Math.max(0, opts.pitch))
    utterance.volume = Math.min(1, Math.max(0, opts.volume))

    const rawVoices = this.readRawVoices()
    const matchedVoice = rawVoices.find(
      (voice) =>
        voice.voiceURI === opts.voiceId ||
        `${voice.name}::${voice.lang}` === opts.voiceId
    )
    if (matchedVoice) {
      utterance.voice = matchedVoice
      utterance.lang = matchedVoice.lang
    } else if (opts.lang) {
      utterance.lang = opts.lang
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false

      const cleanup = () => {
        if (this.activeId === utteranceId) {
          this.activeId = null
          this.activeUtterance = null
        }
        this.cancelledIds.delete(utteranceId)
      }

      const resolveClean = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      }

      const rejectClean = (code: string) => {
        if (settled) return
        settled = true
        cleanup()
        reject(new TtsSynthesisError(code))
      }

      utterance.onstart = () => {
        if (this.cancelledIds.has(utteranceId) || this.activeId !== utteranceId) {
          return
        }
        opts.onStart?.()
      }

      utterance.onboundary = (event) => {
        if (this.cancelledIds.has(utteranceId) || this.activeId !== utteranceId) {
          return
        }
        const raw = event as SpeechSynthesisEvent & { charLength?: number }
        if (typeof raw.charIndex === "number") {
          opts.onBoundary?.({
            charIndex: raw.charIndex,
            charLength:
              typeof raw.charLength === "number" ? raw.charLength : undefined,
            name: raw.name,
          })
        }
      }

      utterance.onend = () => {
        resolveClean()
      }

      utterance.onerror = (event) => {
        const errorCode = (event as SpeechSynthesisErrorEvent).error || "synthesis-failed"
        if (
          this.cancelledIds.has(utteranceId) ||
          errorCode === "canceled" ||
          errorCode === "interrupted"
        ) {
          resolveClean()
          return
        }
        rejectClean(errorCode)
      }

      try {
        synth.speak(utterance)
      } catch {
        rejectClean("speak-threw")
      }
    })
  }

  pause(): void {
    if (!isWebSpeechSupported()) return
    try {
      window.speechSynthesis.pause()
    } catch {
      // Ignored: player pause relies on cancel() + sentence restart per §5.2.
    }
  }

  resume(): void {
    if (!isWebSpeechSupported()) return
    try {
      window.speechSynthesis.resume()
    } catch {
      // Ignored: player resume restarts from saved sentence index.
    }
  }

  cancel(): void {
    if (this.activeId !== null) {
      this.cancelledIds.add(this.activeId)
      this.activeId = null
    }
    this.activeUtterance = null
    if (!isWebSpeechSupported()) return
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Best-effort cancel.
    }
  }
}

export function isSynthesisCurrentlyActive(): boolean {
  if (!isWebSpeechSupported()) return false
  try {
    return Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending)
  } catch {
    return false
  }
}
