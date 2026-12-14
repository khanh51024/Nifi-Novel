"use client"

import * as React from "react"
import { cn } from "cn"
import { SquareIcon, Volume2Icon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import type { TtsLang, VoiceInfo } from "./tts-engine"
import { useVoiceSettingsStore } from "./voice-settings-store"
import {
  matchesVoiceLang,
  selectPreferredVoice,
} from "./web-speech-engine"

const AUTO_VOICE_VALUE = "__auto__"

export interface VoicePickerProps {
  lang: TtsLang
  voices: readonly VoiceInfo[]
  voicesLoaded: boolean
  isTesting?: boolean
  onTestVoice?: (lang: TtsLang) => void
  onStopTest?: () => void
  showPrivacyNote?: boolean
  compact?: boolean
}

export function VoicePicker({
  lang,
  voices,
  voicesLoaded,
  isTesting = false,
  onTestVoice,
  onStopTest,
  showPrivacyNote = true,
  compact = false,
}: VoicePickerProps) {
  const selectId = React.useId()
  const rateId = React.useId()
  const pitchId = React.useId()
  const volumeId = React.useId()

  const langSettings = useVoiceSettingsStore((state) => state.settings[lang])
  const offlineOnly = useVoiceSettingsStore((state) => state.settings.offlineOnly)
  const updateSettings = useVoiceSettingsStore((state) => state.updateSettings)
  const updateLangSettings = useVoiceSettingsStore(
    (state) => state.updateLangSettings
  )

  const matchingVoices = React.useMemo(
    () => voices.filter((voice) => matchesVoiceLang(voice.lang, lang)),
    [lang, voices]
  )
  const filteredVoices = React.useMemo(
    () =>
      offlineOnly
        ? matchingVoices.filter((voice) => voice.localService)
        : matchingVoices,
    [matchingVoices, offlineOnly]
  )

  const selection = React.useMemo(
    () =>
      selectPreferredVoice(voices, {
        lang,
        preferredVoiceURI: langSettings.voiceURI,
        offlineOnly,
      }),
    [lang, langSettings.voiceURI, offlineOnly, voices]
  )

  const selectedValue =
    langSettings.voiceURI &&
    filteredVoices.some((voice) => voice.voiceURI === langSettings.voiceURI)
      ? langSettings.voiceURI
      : AUTO_VOICE_VALUE

  const hasSelectedOnlineVoice =
    selection.voice !== null && !selection.voice.localService
  const hasAnyOnlineVoice = matchingVoices.some((voice) => !voice.localService)

  const langLabel = t(`settings.voice.languages.${lang}`)

  return (
    <div className={cn("min-w-0", compact ? "space-y-4" : "space-y-5")}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={selectId} className="text-sm font-medium">
            {t("tts.voiceLabel", { lang: langLabel })}
          </Label>
          {selection.voice ? (
            <Badge variant="outline" className="text-xs font-normal">
              {selection.voice.localService
                ? t("tts.voiceLocalTag")
                : t("tts.voiceOnlineTag")}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select
            value={selectedValue}
            onValueChange={(value) =>
              updateLangSettings(lang, {
                voiceURI: value === AUTO_VOICE_VALUE ? null : value,
              })
            }
            disabled={!voicesLoaded || filteredVoices.length === 0}
          >
            <SelectTrigger
              id={selectId}
              className="w-full min-w-0 max-w-full overflow-hidden sm:flex-1 [&_[data-slot=select-value]]:block [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
            >
              <SelectValue
                placeholder={
                  !voicesLoaded
                    ? t("tts.voiceLoading")
                    : t("tts.voiceAutoOption")
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO_VOICE_VALUE}>
                {t("tts.voiceAutoOption")}
              </SelectItem>
              {filteredVoices.map((voice) => (
                <SelectItem key={voice.id} value={voice.voiceURI}>
                  {`${voice.name} (${voice.lang}) — ${
                    voice.localService
                      ? t("tts.voiceLocalTag")
                      : t("tts.voiceOnlineTag")
                  }`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {onTestVoice ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9 shrink-0"
              disabled={!voicesLoaded || selection.voice === null}
              onClick={() => {
                if (isTesting && onStopTest) {
                  onStopTest()
                } else {
                  onTestVoice(lang)
                }
              }}
            >
              {isTesting ? (
                <>
                  <SquareIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("settings.voice.stopTestButton")}</span>
                </>
              ) : (
                <>
                  <Volume2Icon aria-hidden="true" className="size-4" />
                  <span>{t("settings.voice.testButton")}</span>
                </>
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {voicesLoaded && selection.reason === "no_voices_for_lang" ? (
        <InlineAlert
          variant="warning"
          title={t("tts.noVoiceTitle", { lang: langLabel })}
          description={
            <div className="space-y-1.5 text-xs">
              <p>{t("tts.noVoiceDesc")}</p>
              <ul className="list-disc space-y-0.5 pl-4">
                <li>{t("tts.osGuideWindows")}</li>
                <li>{t("tts.osGuideMac")}</li>
                <li>{t("tts.osGuideAndroid")}</li>
                <li>{t("tts.osGuideIos")}</li>
              </ul>
            </div>
          }
        />
      ) : null}

      {voicesLoaded && selection.reason === "offline_only_blocked" ? (
        <InlineAlert
          variant="warning"
          title={t("tts.offlineBlockedTitle", { lang: langLabel })}
          description={t("tts.offlineBlockedDesc")}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateSettings({ offlineOnly: false })}
            >
              {t("tts.disableOfflineOnly")}
            </Button>
          }
        />
      ) : null}

      {showPrivacyNote && (!offlineOnly && (hasSelectedOnlineVoice || hasAnyOnlineVoice)) ? (
        <InlineAlert
          variant="info"
          title={t("tts.privacyTitle")}
          description={t("tts.privacyOnlineVoiceDesc")}
        />
      ) : null}

      <div className="space-y-2">
        <Label htmlFor={rateId} className="text-sm font-medium tabular-nums">
          {t("tts.rateLabel", {
            value: formatNumber(langSettings.rate, {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            }),
          })}
        </Label>
        <Slider
          id={rateId}
          aria-label={t("tts.rateLabel", {
            value: formatNumber(langSettings.rate, {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            }),
          })}
          min={0.5}
          max={2}
          step={0.1}
          value={[langSettings.rate]}
          onValueChange={([value]) => {
            if (typeof value === "number") {
              updateLangSettings(lang, { rate: Number(value.toFixed(1)) })
            }
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={pitchId} className="text-sm font-medium tabular-nums">
            {t("tts.pitchLabel", {
              value: formatNumber(langSettings.pitch, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              }),
            })}
          </Label>
          <Slider
            id={pitchId}
            aria-label={t("tts.pitchLabel", {
              value: formatNumber(langSettings.pitch, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              }),
            })}
            min={0}
            max={2}
            step={0.1}
            value={[langSettings.pitch]}
            onValueChange={([value]) => {
              if (typeof value === "number") {
                updateLangSettings(lang, { pitch: Number(value.toFixed(1)) })
              }
            }}
          />
        </div>

        <div className="min-w-0 space-y-2">
          <Label htmlFor={volumeId} className="text-sm font-medium tabular-nums">
            {t("tts.volumeLabel", {
              percent: formatNumber(Math.round(langSettings.volume * 100)),
            })}
          </Label>
          <Slider
            id={volumeId}
            aria-label={t("tts.volumeLabel", {
              percent: formatNumber(Math.round(langSettings.volume * 100)),
            })}
            min={0}
            max={1}
            step={0.05}
            value={[langSettings.volume]}
            onValueChange={([value]) => {
              if (typeof value === "number") {
                updateLangSettings(lang, { volume: Number(value.toFixed(2)) })
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}
