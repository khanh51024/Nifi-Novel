"use client"

import * as React from "react"
import { Loader2Icon, RotateCcwIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { parseLibraryProblem } from "@/features/library/library-api"
import type { TtsLang, VoiceInfo } from "@/features/tts/tts-engine"
import { VoicePicker } from "@/features/tts/voice-picker"
import {
  type SleepMinutes,
  useVoiceSettingsStore,
} from "@/features/tts/voice-settings-store"
import {
  isWebSpeechSupported,
  selectPreferredVoice,
  WebSpeechEngine,
} from "@/features/tts/web-speech-engine"

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

const emptySubscribe = () => () => {}

const LANGUAGES: readonly TtsLang[] = ["vi", "en", "zh"]
const SLEEP_OPTIONS: readonly SleepMinutes[] = [0, 15, 30, 45, 60]

export interface VoiceSettingsTabProps {
  userId: string
  initialVoiceSettings: unknown
}

export function VoiceSettingsTab({
  userId,
  initialVoiceSettings,
}: VoiceSettingsTabProps) {
  const settings = useVoiceSettingsStore((state) => state.settings)
  const localEditVersion = useVoiceSettingsStore(
    (state) => state.localEditVersion
  )
  const updateSettings = useVoiceSettingsStore((state) => state.updateSettings)
  const resetSettings = useVoiceSettingsStore((state) => state.resetSettings)
  const syncFromServerOnce = useVoiceSettingsStore(
    (state) => state.syncFromServerOnce
  )
  const markHydrated = useVoiceSettingsStore((state) => state.markHydrated)

  const lastSyncedEditVersionRef = React.useRef(localEditVersion)
  const engineRef = React.useRef<WebSpeechEngine | null>(null)
  const testRunRef = React.useRef(0)

  const supported = React.useSyncExternalStore(
    emptySubscribe,
    isWebSpeechSupported,
    () => true
  )
  const [voices, setVoices] = React.useState<VoiceInfo[]>([])
  const [voicesLoadedState, setVoicesLoadedState] = React.useState(false)
  const [testingLang, setTestingLang] = React.useState<TtsLang | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const voicesLoaded = !supported || voicesLoadedState

  useIsomorphicLayoutEffect(() => {
    useVoiceSettingsStore.persist.rehydrate()
    syncFromServerOnce(userId, initialVoiceSettings)
    markHydrated()
    lastSyncedEditVersionRef.current =
      useVoiceSettingsStore.getState().localEditVersion
  }, [initialVoiceSettings, markHydrated, syncFromServerOnce, userId])

  React.useEffect(() => {
    if (!supported) return

    const engine = new WebSpeechEngine()
    engineRef.current = engine
    let cancelled = false

    void engine.waitForVoices().then((loaded) => {
      if (!cancelled) {
        setVoices(loaded)
        setVoicesLoadedState(true)
      }
    })

    const unsubscribe = engine.subscribeVoicesChanged((updated) => {
      if (!cancelled) {
        setVoices(updated)
        setVoicesLoadedState(true)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
      engine.cancel()
    }
  }, [supported])

  // Stop preview speech if Next.js <Activity> hides this tab.
  useIsomorphicLayoutEffect(() => {
    return () => {
      testRunRef.current += 1
      engineRef.current?.cancel()
      setTestingLang(null)
    }
  }, [])

  React.useEffect(() => {
    if (localEditVersion === lastSyncedEditVersionRef.current) return

    const targetVersion = localEditVersion
    const payloadVoice = settings
    const timer = window.setTimeout(() => {
      void (async () => {
        setIsSaving(true)
        try {
          const response = await fetch("/api/v1/me/settings", {
            method: "PUT",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ voice: payloadVoice }),
          })

          if (!response.ok) {
            const problem = await parseLibraryProblem(
              response,
              t("settings.voice.errorFallback")
            )
            notify.fromProblem(problem)
            return
          }

          lastSyncedEditVersionRef.current = targetVersion
          notify.success(t("settings.voice.savedToast"))
        } catch {
          notify.error(t("settings.voice.errorFallback"))
        } finally {
          setIsSaving(false)
        }
      })()
    }, 800)

    return () => window.clearTimeout(timer)
  }, [localEditVersion, settings])

  const handleStopTest = React.useCallback(() => {
    testRunRef.current += 1
    engineRef.current?.cancel()
    setTestingLang(null)
  }, [])

  const handleTestVoice = React.useCallback(
    (lang: TtsLang) => {
      const engine = engineRef.current
      if (!engine) return

      const langConfig = settings[lang]
      const selection = selectPreferredVoice(voices, {
        lang,
        preferredVoiceURI: langConfig.voiceURI,
        offlineOnly: settings.offlineOnly,
      })
      if (!selection.voice) return

      const token = ++testRunRef.current
      engine.cancel()
      setTestingLang(lang)

      void engine
        .speak(t(`settings.voice.testSample.${lang}`), {
          voiceId: selection.voice.voiceURI,
          rate: langConfig.rate,
          pitch: langConfig.pitch,
          volume: langConfig.volume,
          lang,
        })
        .catch(() => {
          if (testRunRef.current === token) {
            notify.error(t("tts.statusError"))
          }
        })
        .finally(() => {
          if (testRunRef.current === token) {
            setTestingLang(null)
          }
        })
    },
    [settings, voices]
  )

  return (
    <section className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("settings.voice.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("settings.voice.description")}
          </p>
        </div>

        {isSaving ? (
          <div
            aria-live="polite"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground"
          >
            <Loader2Icon aria-hidden="true" className="size-3.5 animate-spin" />
            <span>{t("settings.voice.savingLabel")}</span>
          </div>
        ) : null}
      </div>

      {!supported ? (
        <InlineAlert
          variant="warning"
          title={t("settings.voice.unsupportedTitle")}
          description={t("settings.voice.unsupportedDesc")}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">
              {t("settings.voice.perLanguageTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("settings.voice.perLanguageDesc")}
            </p>
          </div>

          <div className="space-y-4">
            {LANGUAGES.map((lang) => (
              <div
                key={lang}
                className="min-w-0 rounded-xl border border-border bg-card p-5"
              >
                <h3 className="mb-4 text-sm font-semibold text-foreground">
                  {t(`settings.voice.languages.${lang}`)}
                </h3>
                <VoicePicker
                  lang={lang}
                  voices={voices}
                  voicesLoaded={voicesLoaded}
                  isTesting={testingLang === lang}
                  onTestVoice={supported ? handleTestVoice : undefined}
                  onStopTest={handleStopTest}
                  showPrivacyNote={false}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-5 lg:sticky lg:top-6">
          <h2 className="text-base font-semibold">
            {t("settings.voice.generalTitle")}
          </h2>

          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="voice-settings-offline" className="text-sm font-medium">
                  {t("tts.offlineOnlyLabel")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("tts.offlineOnlyHint")}
                </p>
              </div>
              <Switch
                id="voice-settings-offline"
                checked={settings.offlineOnly}
                onCheckedChange={(checked) =>
                  updateSettings({ offlineOnly: checked })
                }
              />
            </div>

            {!settings.offlineOnly ? (
              <InlineAlert
                variant="info"
                title={t("tts.privacyTitle")}
                description={t("tts.privacyOnlineVoiceDesc")}
              />
            ) : null}

            <Separator />

            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="voice-settings-highlight" className="text-sm font-medium">
                {t("tts.highlightLabel")}
              </Label>
              <Switch
                id="voice-settings-highlight"
                checked={settings.highlight}
                onCheckedChange={(checked) =>
                  updateSettings({ highlight: checked })
                }
              />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="voice-settings-autonext" className="text-sm font-medium">
                  {t("tts.autoNextLabel")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("tts.autoNextHint")}
                </p>
              </div>
              <Switch
                id="voice-settings-autonext"
                checked={settings.autoNextChapter}
                onCheckedChange={(checked) =>
                  updateSettings({ autoNextChapter: checked })
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="voice-settings-sleep" className="text-sm font-medium">
                {t("tts.sleepTimerLabel")}
              </Label>
              <Select
                value={String(settings.sleepMinutes)}
                onValueChange={(value) => {
                  const parsed = Number(value) as SleepMinutes
                  if (SLEEP_OPTIONS.includes(parsed)) {
                    updateSettings({ sleepMinutes: parsed })
                  }
                }}
              >
                <SelectTrigger id="voice-settings-sleep" className="w-full min-w-0 max-w-full overflow-hidden">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SLEEP_OPTIONS.map((minutes) => (
                    <SelectItem key={minutes} value={String(minutes)}>
                      {t(`tts.sleepOptions.${minutes}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => {
              handleStopTest()
              resetSettings()
              notify.info(t("settings.voice.resetToast"))
            }}
          >
            <RotateCcwIcon aria-hidden="true" className="size-4" />
            <span>{t("settings.voice.resetButton")}</span>
          </Button>
        </div>
      </div>
    </section>
  )
}
