"use client"

import * as React from "react"
import { Loader2Icon } from "lucide-react"

import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { parseLibraryProblem } from "@/features/library/library-api"
import { DisplaySettingsControls } from "@/features/reader/display-settings-panel"
import {
  applyReaderSettingsToElement,
  useReaderSettingsStore,
} from "@/features/reader/reader-settings-store"
import type { ReaderSettings } from "@/lib/contracts/library"
import "@/features/reader/reader.css"

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export interface ReaderSettingsTabProps {
  userId: string
  initialReaderSettings: ReaderSettings
}

export function ReaderSettingsTab({
  userId,
  initialReaderSettings,
}: ReaderSettingsTabProps) {
  const previewRef = React.useRef<HTMLDivElement>(null)

  const settings = useReaderSettingsStore((state) => state.settings)
  const localEditVersion = useReaderSettingsStore(
    (state) => state.localEditVersion
  )
  const syncFromServerOnce = useReaderSettingsStore(
    (state) => state.syncFromServerOnce
  )
  const markHydrated = useReaderSettingsStore((state) => state.markHydrated)

  const lastSyncedEditVersionRef = React.useRef(localEditVersion)
  const [isSaving, setIsSaving] = React.useState(false)

  useIsomorphicLayoutEffect(() => {
    useReaderSettingsStore.persist.rehydrate()
    syncFromServerOnce(userId, initialReaderSettings)
    markHydrated()
    applyReaderSettingsToElement(
      previewRef.current,
      useReaderSettingsStore.getState().settings,
      { isVietnameseSource: false, hasTranslation: true }
    )
  }, [initialReaderSettings, markHydrated, syncFromServerOnce, userId])

  React.useEffect(() => {
    applyReaderSettingsToElement(previewRef.current, settings, {
      isVietnameseSource: false,
      hasTranslation: true,
    })
  }, [settings])

  React.useEffect(() => {
    if (localEditVersion === lastSyncedEditVersionRef.current) return

    const targetVersion = localEditVersion
    const payloadReader = settings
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
            body: JSON.stringify({ reader: payloadReader }),
          })

          if (!response.ok) {
            const problem = await parseLibraryProblem(
              response,
              t("settings.reader.errorFallback")
            )
            notify.fromProblem(problem)
            return
          }

          lastSyncedEditVersionRef.current = targetVersion
          notify.success(t("settings.reader.savedToast"))
        } catch {
          notify.error(t("settings.reader.errorFallback"))
        } finally {
          setIsSaving(false)
        }
      })()
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [localEditVersion, settings])

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("settings.reader.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("settings.reader.description")}
          </p>
        </div>

        {isSaving ? (
          <div
            aria-live="polite"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground"
          >
            <Loader2Icon aria-hidden="true" className="size-3.5 animate-spin" />
            <span>{t("settings.reader.savingLabel")}</span>
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
        <div className="rounded-xl border border-border bg-card p-5">
          <DisplaySettingsControls sourceLang="en" hasTranslation />
        </div>

        <div className="space-y-3 lg:sticky lg:top-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {t("settings.reader.previewHeading")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("settings.reader.previewHint")}
            </p>
          </div>

          <div
            ref={previewRef}
            data-reader-root="true"
            data-source-lang="en"
            data-has-translation="true"
            className="overflow-hidden rounded-xl border border-border p-5 transition-colors sm:p-6"
            style={{ borderColor: "var(--reader-border)" }}
          >
            <div className="reader-container mx-auto">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: "var(--reader-border)" }}>
                <h3 className="text-base font-semibold">
                  {t("settings.reader.previewTitle")}
                </h3>
                <Badge
                  variant="outline"
                  style={{
                    borderColor: "var(--reader-border)",
                    color: "var(--reader-muted-fg)",
                  }}
                >
                  {t("settings.reader.previewBadge")}
                </Badge>
              </div>

              <div className="reader-prose">
                <div className="reader-paragraph-group">
                  <p className="reader-paragraph" data-reader-part="original">
                    {t("settings.reader.previewOriginal")}
                  </p>
                  <p className="reader-paragraph" data-reader-part="translation">
                    {t("settings.reader.previewTranslated")}
                  </p>
                </div>

                <div className="reader-paragraph-group">
                  <p className="reader-paragraph" data-reader-part="original">
                    {t("settings.reader.previewParagraphSecondOriginal")}
                  </p>
                  <p className="reader-paragraph" data-reader-part="translation">
                    {t("settings.reader.previewParagraphSecondTranslated")}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
