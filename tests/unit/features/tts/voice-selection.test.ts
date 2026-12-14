import { describe, expect, it } from "vitest"

import type { VoiceInfo } from "@/features/tts/tts-engine"
import {
  cloneDefaultVoiceSettings,
  normalizeVoiceSettings,
} from "@/features/tts/voice-settings-store"
import {
  matchesVoiceLang,
  selectPreferredVoice,
} from "@/features/tts/web-speech-engine"
import { DEFAULT_VOICE_SETTINGS } from "@/lib/contracts/library"

const SAMPLE_VOICES: VoiceInfo[] = [
  {
    id: "en-online",
    voiceURI: "en-online",
    name: "Google US English",
    lang: "en-US",
    localService: false,
    isDefault: false,
  },
  {
    id: "en-local",
    voiceURI: "en-local",
    name: "Microsoft David",
    lang: "en-US",
    localService: true,
    isDefault: true,
  },
  {
    id: "vi-online",
    voiceURI: "vi-online",
    name: "Microsoft HoaiMy Online",
    lang: "vi-VN",
    localService: false,
    isDefault: false,
  },
]

describe("voice selection and normalization", () => {
  it("matches language codes by prefix without cross-matching", () => {
    expect(matchesVoiceLang("vi_VN", "vi")).toBe(true)
    expect(matchesVoiceLang("zh-CN", "zh")).toBe(true)
    expect(matchesVoiceLang("en-GB", "vi")).toBe(false)
  })

  it("prioritizes user choice -> localService -> online and detects offlineOnly block", () => {
    const pickedDefault = selectPreferredVoice(SAMPLE_VOICES, {
      lang: "en",
      preferredVoiceURI: null,
      offlineOnly: false,
    })
    expect(pickedDefault).toEqual({
      voice: SAMPLE_VOICES[1],
      reason: "ok",
    })

    const pickedUser = selectPreferredVoice(SAMPLE_VOICES, {
      lang: "en",
      preferredVoiceURI: "en-online",
      offlineOnly: false,
    })
    expect(pickedUser.voice?.voiceURI).toBe("en-online")

    const blockedVi = selectPreferredVoice(SAMPLE_VOICES, {
      lang: "vi",
      preferredVoiceURI: null,
      offlineOnly: true,
    })
    expect(blockedVi).toEqual({
      voice: null,
      reason: "offline_only_blocked",
    })

    const missingZh = selectPreferredVoice(SAMPLE_VOICES, {
      lang: "zh",
      preferredVoiceURI: null,
      offlineOnly: false,
    })
    expect(missingZh).toEqual({
      voice: null,
      reason: "no_voices_for_lang",
    })
  })

  it("normalizes legacy empty or corrupted voice settings safely", () => {
    expect(normalizeVoiceSettings({})).toEqual(DEFAULT_VOICE_SETTINGS)
    expect(normalizeVoiceSettings(null)).toEqual(cloneDefaultVoiceSettings())
    expect(normalizeVoiceSettings({ vi: { rate: 99 } })).toEqual(
      DEFAULT_VOICE_SETTINGS
    )
    expect(
      normalizeVoiceSettings({
        vi: { voiceURI: "vi-local", rate: 1.5, pitch: 1.1, volume: 0.8 },
        offlineOnly: false,
      })
    ).toMatchObject({
      vi: { voiceURI: "vi-local", rate: 1.5, pitch: 1.1, volume: 0.8 },
      offlineOnly: false,
      en: DEFAULT_VOICE_SETTINGS.en,
    })
  })
})
