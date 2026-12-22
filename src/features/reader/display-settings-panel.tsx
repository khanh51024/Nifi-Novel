"use client"

import * as React from "react"
import { cn } from "cn"
import { RotateCcwIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import {
  getContrastRatio,
  useReaderSettingsStore,
} from "@/features/reader/reader-settings-store"
import type { ChapterPayload } from "@/lib/contracts/catalog"
import type { ReaderSettings } from "@/lib/contracts/library"

const THEME_ITEMS: ReadonlyArray<{
  value: ReaderSettings["theme"]
  swatchBg: string
  swatchFg: string
}> = [
  { value: "system", swatchBg: "linear-gradient(135deg,#fff 50%,#1c1e24 50%)", swatchFg: "#171717" },
  { value: "light", swatchBg: "#ffffff", swatchFg: "#171717" },
  { value: "sepia", swatchBg: "#f4ecd8", swatchFg: "#382b1d" },
  { value: "soft-blue", swatchBg: "#eaf2f8", swatchFg: "#12263a" },
  { value: "dark", swatchBg: "#1c1e24", swatchFg: "#edeff4" },
  { value: "oled", swatchBg: "#000000", swatchFg: "#e5e7eb" },
  { value: "custom", swatchBg: "conic-gradient(#f59e0b,#10b981,#3b82f6,#f59e0b)", swatchFg: "#ffffff" },
]

const FONT_OPTIONS: ReadonlyArray<ReaderSettings["fontFamily"]> = [
  "serif",
  "sans-serif",
  "accessible",
  "system",
]

const WIDTH_OPTIONS: ReadonlyArray<ReaderSettings["contentWidth"]> = [
  "narrow",
  "medium",
  "wide",
  "full",
]

const ALIGN_OPTIONS: ReadonlyArray<ReaderSettings["textAlign"]> = [
  "left",
  "justify",
]

const READING_MODE_OPTIONS: ReadonlyArray<ReaderSettings["readingMode"]> = [
  "scroll",
  "paginated",
]

const DISPLAY_LANG_OPTIONS: ReadonlyArray<ReaderSettings["displayLanguage"]> = [
  "translation",
  "original",
  "bilingual",
]

const KEEP_AWAKE_OPTIONS: ReadonlyArray<ReaderSettings["keepAwake"]> = [
  "off",
  "while-listening",
  "always",
]

export interface DisplaySettingsControlsProps {
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  hasTranslation: boolean
  className?: string
}

export function DisplaySettingsControls({
  sourceLang,
  hasTranslation,
  className,
}: DisplaySettingsControlsProps) {
  const settings = useReaderSettingsStore((state) => state.settings)
  const keyboardShortcutsEnabled = useReaderSettingsStore(
    (state) => state.keyboardShortcutsEnabled
  )
  const updateSettings = useReaderSettingsStore((state) => state.updateSettings)
  const resetSettings = useReaderSettingsStore((state) => state.resetSettings)
  const setKeyboardShortcutsEnabled = useReaderSettingsStore(
    (state) => state.setKeyboardShortcutsEnabled
  )

  const contrastRatio = getContrastRatio(
    settings.backgroundColor,
    settings.textColor
  )
  const contrastFormatted = formatNumber(Number(contrastRatio.toFixed(2)))
  const showContrastWarning =
    settings.theme === "custom" && contrastRatio < 4.5

  const showDisplayLanguage = sourceLang !== "vi"

  return (
    <div className={cn("space-y-5", className)}>
          {/* Theme */}
          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-foreground">
              {t("reader.themeLabel")}
            </legend>
            <div
              role="radiogroup"
              aria-label={t("reader.themeLabel")}
              className="grid grid-cols-2 gap-2"
            >
              {THEME_ITEMS.map((item) => {
                const selected = settings.theme === item.value
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => updateSettings({ theme: item.value })}
                    className={`flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors ${
                      selected
                        ? "border-primary bg-primary/10 font-medium text-foreground"
                        : "border-border bg-background text-foreground hover:bg-muted"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-5 shrink-0 rounded-full border border-border"
                      style={{ background: item.swatchBg }}
                    />
                    <span className="truncate">
                      {t(`reader.themes.${item.value}`)}
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          {/* Custom colors + WCAG contrast warning */}
          {settings.theme === "custom" ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="reader-custom-bg"
                    className="text-xs font-medium"
                  >
                    {t("reader.backgroundColorLabel")}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="reader-custom-bg"
                      type="color"
                      value={settings.backgroundColor}
                      onChange={(event) =>
                        updateSettings({ backgroundColor: event.target.value })
                      }
                      className="h-9 w-12 cursor-pointer p-1"
                    />
                    <span className="font-mono text-xs uppercase text-muted-foreground">
                      {settings.backgroundColor}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="reader-custom-fg"
                    className="text-xs font-medium"
                  >
                    {t("reader.textColorLabel")}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="reader-custom-fg"
                      type="color"
                      value={settings.textColor}
                      onChange={(event) =>
                        updateSettings({ textColor: event.target.value })
                      }
                      className="h-9 w-12 cursor-pointer p-1"
                    />
                    <span className="font-mono text-xs uppercase text-muted-foreground">
                      {settings.textColor}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-xs text-muted-foreground tabular-nums">
                {t("reader.contrastRatioLabel", { ratio: contrastFormatted })}
              </p>

              {showContrastWarning ? (
                <InlineAlert
                  variant="warning"
                  title={t("reader.contrastWarningTitle", {
                    ratio: contrastFormatted,
                  })}
                  description={t("reader.contrastWarningDesc")}
                />
              ) : null}
            </div>
          ) : null}

          <Separator />

          {/* Display language (hidden for Vietnamese source novels) */}
          {showDisplayLanguage ? (
            <div className="space-y-2.5">
              <Label className="text-sm font-medium text-foreground">
                {t("reader.displayLanguageLabel")}
              </Label>
              <RadioGroup
                value={settings.displayLanguage}
                onValueChange={(value) =>
                  updateSettings({
                    displayLanguage: value as ReaderSettings["displayLanguage"],
                  })
                }
                disabled={!hasTranslation}
                className="grid grid-cols-3 gap-2"
              >
                {DISPLAY_LANG_OPTIONS.map((option) => (
                  <label
                    key={option}
                    className={`flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                      settings.displayLanguage === option
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    } ${!hasTranslation ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <RadioGroupItem
                      value={option}
                      id={`reader-lang-${option}`}
                      className="sr-only"
                    />
                    <span>{t(`reader.displayLanguages.${option}`)}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>
          ) : null}

          {/* Font family */}
          <div className="space-y-2">
            <Label htmlFor="reader-font-select" className="text-sm font-medium">
              {t("reader.fontFamilyLabel")}
            </Label>
            <Select
              value={settings.fontFamily}
              onValueChange={(value) =>
                updateSettings({
                  fontFamily: value as ReaderSettings["fontFamily"],
                })
              }
            >
              <SelectTrigger id="reader-font-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FONT_OPTIONS.map((font) => (
                  <SelectItem key={font} value={font}>
                    {t(`reader.fontFamilies.${font}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Font size */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="reader-font-size" className="text-sm font-medium">
                {t("reader.fontSizeLabel", {
                  size: formatNumber(settings.fontSize),
                })}
              </Label>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="Giảm cỡ chữ"
                  disabled={settings.fontSize <= 14}
                  onClick={() =>
                    updateSettings({ fontSize: Math.max(14, settings.fontSize - 1) })
                  }
                >
                  −
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="Tăng cỡ chữ"
                  disabled={settings.fontSize >= 32}
                  onClick={() =>
                    updateSettings({ fontSize: Math.min(32, settings.fontSize + 1) })
                  }
                >
                  +
                </Button>
              </div>
            </div>
            <Slider
              id="reader-font-size"
              aria-label={t("reader.fontSizeLabel", {
                size: formatNumber(settings.fontSize),
              })}
              min={14}
              max={32}
              step={1}
              value={[settings.fontSize]}
              onValueChange={([val]) => {
                if (typeof val === "number") updateSettings({ fontSize: val })
              }}
            />
          </div>

          {/* Line height */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              {t("reader.lineHeightLabel", {
                value: formatNumber(settings.lineHeight, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              })}
            </Label>
            <Slider
              aria-label={t("reader.lineHeightLabel", {
                value: formatNumber(settings.lineHeight, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              })}
              min={1.4}
              max={2.2}
              step={0.1}
              value={[settings.lineHeight]}
              onValueChange={([val]) => {
                if (typeof val === "number") updateSettings({ lineHeight: val })
              }}
            />
          </div>

          {/* Paragraph spacing */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              {t("reader.paragraphSpacingLabel", {
                value: formatNumber(settings.paragraphSpacing, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              })}
            </Label>
            <Slider
              aria-label={t("reader.paragraphSpacingLabel", {
                value: formatNumber(settings.paragraphSpacing, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              })}
              min={0.5}
              max={2}
              step={0.1}
              value={[settings.paragraphSpacing]}
              onValueChange={([val]) => {
                if (typeof val === "number") {
                  updateSettings({ paragraphSpacing: val })
                }
              }}
            />
          </div>

          {/* Content width */}
          <div className="space-y-2">
            <Label htmlFor="reader-width-select" className="text-sm font-medium">
              {t("reader.contentWidthLabel")}
            </Label>
            <Select
              value={settings.contentWidth}
              onValueChange={(value) =>
                updateSettings({
                  contentWidth: value as ReaderSettings["contentWidth"],
                })
              }
            >
              <SelectTrigger id="reader-width-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WIDTH_OPTIONS.map((width) => (
                  <SelectItem key={width} value={width}>
                    {t(`reader.contentWidths.${width}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Text alignment */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              {t("reader.textAlignLabel")}
            </Label>
            <RadioGroup
              value={settings.textAlign}
              onValueChange={(value) =>
                updateSettings({
                  textAlign: value as ReaderSettings["textAlign"],
                })
              }
              className="grid grid-cols-2 gap-2"
            >
              {ALIGN_OPTIONS.map((align) => (
                <label
                  key={align}
                  className={`flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                    settings.textAlign === align
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <RadioGroupItem value={align} className="sr-only" />
                  <span>{t(`reader.textAligns.${align}`)}</span>
                </label>
              ))}
            </RadioGroup>
          </div>

          {/* Reading mode */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              {t("reader.readingModeLabel")}
            </Label>
            <RadioGroup
              value={settings.readingMode}
              onValueChange={(value) =>
                updateSettings({
                  readingMode: value as ReaderSettings["readingMode"],
                })
              }
              className="grid grid-cols-2 gap-2"
            >
              {READING_MODE_OPTIONS.map((mode) => (
                <label
                  key={mode}
                  className={`flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-center text-sm font-medium transition-colors ${
                    settings.readingMode === mode
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <RadioGroupItem value={mode} className="sr-only" />
                  <span>{t(`reader.readingModes.${mode}`)}</span>
                </label>
              ))}
            </RadioGroup>
            {settings.readingMode === "paginated" ? (
              <InlineAlert
                variant="info"
                description={t("reader.paginatedComingSoon")}
              />
            ) : null}
          </div>

          {/* Keep awake */}
          <div className="space-y-2">
            <Label
              htmlFor="reader-keep-awake-select"
              className="text-sm font-medium"
            >
              {t("reader.keepAwakeLabel")}
            </Label>
            <Select
              value={settings.keepAwake}
              onValueChange={(value) =>
                updateSettings({
                  keepAwake: value as ReaderSettings["keepAwake"],
                })
              }
            >
              <SelectTrigger id="reader-keep-awake-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KEEP_AWAKE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(`reader.keepAwakeOptions.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Switches */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-3">
              <Label
                htmlFor="reader-indent-switch"
                className="text-sm font-medium"
              >
                {t("reader.indentFirstLineLabel")}
              </Label>
              <Switch
                id="reader-indent-switch"
                checked={settings.indentFirstLine}
                onCheckedChange={(checked) =>
                  updateSettings({ indentFirstLine: checked })
                }
              />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <Label
                  htmlFor="reader-shortcuts-switch"
                  className="text-sm font-medium"
                >
                  {t("reader.keyboardShortcutsLabel")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("reader.keyboardShortcutsHint")}
                </p>
              </div>
              <Switch
                id="reader-shortcuts-switch"
                checked={keyboardShortcutsEnabled}
                onCheckedChange={setKeyboardShortcutsEnabled}
              />
            </div>
          </div>

          <Separator />

          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => {
              resetSettings()
              notify.info(t("reader.resetDone"))
            }}
          >
            <RotateCcwIcon aria-hidden="true" className="size-4" />
            <span>{t("reader.resetDefaults")}</span>
          </Button>
        </div>
  )
}

export interface DisplaySettingsPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sourceLang: ChapterPayload["novel"]["sourceLang"]
  hasTranslation: boolean
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

export function DisplaySettingsPanel({
  open,
  onOpenChange,
  sourceLang,
  hasTranslation,
  returnFocusToRef,
}: DisplaySettingsPanelProps) {
  const [isMobile, setIsMobile] = React.useState(false)
  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)")
    const sync = () => setIsMobile(media.matches)
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className="max-h-[85vh] overflow-y-auto sm:max-h-screen sm:w-96 sm:max-w-sm"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        <SheetHeader className="border-b border-border pb-3">
          <SheetTitle>{t("reader.settingsTitle")}</SheetTitle>
          <SheetDescription>{t("reader.settingsDesc")}</SheetDescription>
        </SheetHeader>

        <DisplaySettingsControls
          sourceLang={sourceLang}
          hasTranslation={hasTranslation}
          className="px-4 pb-6"
        />
      </SheetContent>
    </Sheet>
  )
}
