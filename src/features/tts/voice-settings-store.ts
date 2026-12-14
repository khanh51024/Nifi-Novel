"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

import {
  DEFAULT_VOICE_SETTINGS,
  type VoiceSettings,
  voiceSettingsSchema,
} from "@/lib/contracts/library"
import type { TtsLang } from "./tts-engine"

export const VOICE_SETTINGS_STORAGE_KEY = "nifinovel:voice-settings:v1"

export type VoiceLangSettings = VoiceSettings["vi"]
export type SleepMinutes = VoiceSettings["sleepMinutes"]

export function cloneDefaultVoiceSettings(): VoiceSettings {
  return voiceSettingsSchema.parse({})
}

export function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const parsed = voiceSettingsSchema.safeParse(raw ?? {})
  if (parsed.success) return parsed.data
  return cloneDefaultVoiceSettings()
}

export function areVoiceSettingsEqual(a: VoiceSettings, b: VoiceSettings): boolean {
  const langs: readonly TtsLang[] = ["vi", "en", "zh"]
  for (const lang of langs) {
    if (
      a[lang].voiceURI !== b[lang].voiceURI ||
      a[lang].rate !== b[lang].rate ||
      a[lang].pitch !== b[lang].pitch ||
      a[lang].volume !== b[lang].volume
    ) {
      return false
    }
  }
  return (
    a.offlineOnly === b.offlineOnly &&
    a.autoNextChapter === b.autoNextChapter &&
    a.sleepMinutes === b.sleepMinutes &&
    a.highlight === b.highlight
  )
}

interface VoiceSettingsState {
  settings: VoiceSettings
  hasHydrated: boolean
  localEditVersion: number
  serverSyncedForUser: string | null
  updateSettings: (patch: Partial<VoiceSettings>) => void
  updateLangSettings: (lang: TtsLang, patch: Partial<VoiceLangSettings>) => void
  resetSettings: () => void
  syncFromServerOnce: (userId: string, rawServerVoice: unknown) => void
  markHydrated: () => void
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}

export const useVoiceSettingsStore = create<VoiceSettingsState>()(
  persist(
    (set, get) => ({
      settings: cloneDefaultVoiceSettings(),
      hasHydrated: false,
      localEditVersion: 0,
      serverSyncedForUser: null,
      updateSettings: (patch) => {
        const current = get().settings
        const next = normalizeVoiceSettings({ ...current, ...patch })
        set((state) => ({
          settings: next,
          localEditVersion: state.localEditVersion + 1,
        }))
      },
      updateLangSettings: (lang, patch) => {
        const current = get().settings
        const next = normalizeVoiceSettings({
          ...current,
          [lang]: { ...current[lang], ...patch },
        })
        set((state) => ({
          settings: next,
          localEditVersion: state.localEditVersion + 1,
        }))
      },
      resetSettings: () => {
        set((state) => ({
          settings: cloneDefaultVoiceSettings(),
          localEditVersion: state.localEditVersion + 1,
        }))
      },
      syncFromServerOnce: (userId, rawServerVoice) => {
        const state = get()
        if (state.serverSyncedForUser === userId) return
        const normalized = normalizeVoiceSettings(rawServerVoice)
        if (areVoiceSettingsEqual(state.settings, normalized)) {
          set({ serverSyncedForUser: userId })
          return
        }
        set({
          settings: normalized,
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
      name: VOICE_SETTINGS_STORAGE_KEY,
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage
      ),
      partialize: (state) => ({
        settings: state.settings,
      }),
      merge: (persisted, current) => {
        if (!persisted || typeof persisted !== "object") return current
        const record = persisted as Record<string, unknown>
        return {
          ...current,
          settings: normalizeVoiceSettings(record.settings),
        }
      },
    }
  )
)

export { DEFAULT_VOICE_SETTINGS }
