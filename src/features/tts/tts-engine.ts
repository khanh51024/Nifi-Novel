export type TtsLang = "vi" | "en" | "zh"

export interface VoiceInfo {
  id: string
  voiceURI: string
  name: string
  lang: string
  localService: boolean
  isDefault: boolean
}

export interface TtsBoundaryDetail {
  charIndex: number
  charLength?: number
  name?: string
}

export interface TtsSpeakOptions {
  voiceId: string
  rate: number
  pitch: number
  volume: number
  lang?: string
  onStart?: () => void
  onBoundary?: (detail: TtsBoundaryDetail) => void
}

/**
 * Abstract speech synthesis contract matching design doc §5.1.
 * Allows swapping browser Web Speech API for server audio in future releases.
 */
export interface TtsEngine {
  listVoices(lang: string): Promise<VoiceInfo[]>
  speak(sentence: string, opts: TtsSpeakOptions): Promise<void>
  pause(): void
  resume(): void
  cancel(): void
}
