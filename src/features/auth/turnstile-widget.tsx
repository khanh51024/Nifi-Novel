"use client"

import * as React from "react"
import Script from "next/script"
import { AlertCircleIcon } from "lucide-react"

import { InlineAlert } from "@/components/common/inline-alert"
import { useTheme } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

interface TurnstileRenderOptions {
  sitekey: string
  theme?: "light" | "dark" | "auto"
  language?: string
  callback?: (token: string) => void
  "expired-callback"?: () => void
  "error-callback"?: () => void
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""

export const isTurnstileEnabled = Boolean(TURNSTILE_SITE_KEY)

export interface TurnstileWidgetProps {
  onTokenChange: (token: string | undefined) => void
  resetSignal: number
  error?: string
}

export function TurnstileWidget({
  onTokenChange,
  resetSignal,
  error,
}: TurnstileWidgetProps) {
  const { resolvedTheme } = useTheme()
  const containerRef = React.useRef<HTMLDivElement>(null)
  const widgetIdRef = React.useRef<string | null>(null)
  const onTokenChangeRef = React.useRef(onTokenChange)
  React.useEffect(() => {
    onTokenChangeRef.current = onTokenChange
  }, [onTokenChange])

  const [scriptLoaded, setScriptLoaded] = React.useState(false)
  const [scriptError, setScriptError] = React.useState(false)
  const [widgetError, setWidgetError] = React.useState<string | null>(null)
  const [scriptKey, setScriptKey] = React.useState(0)

  const turnstileTheme = resolvedTheme === "dark" ? "dark" : "light"

  const mountWidget = React.useCallback(() => {
    if (
      !TURNSTILE_SITE_KEY ||
      !containerRef.current ||
      typeof window === "undefined" ||
      !window.turnstile
    ) {
      return
    }

    if (widgetIdRef.current) {
      window.turnstile.remove(widgetIdRef.current)
      widgetIdRef.current = null
    }

    setWidgetError(null)
    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: turnstileTheme,
      language: "vi",
      callback: (token) => {
        setWidgetError(null)
        onTokenChangeRef.current(token)
      },
      "expired-callback": () => {
        onTokenChangeRef.current(undefined)
        setWidgetError(t("auth.common.turnstileExpired"))
      },
      "error-callback": () => {
        onTokenChangeRef.current(undefined)
        setWidgetError(t("auth.common.turnstileLoadError"))
      },
    })
  }, [turnstileTheme])

  React.useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return
    if (scriptLoaded || (typeof window !== "undefined" && window.turnstile)) {
      mountWidget()
    }
    return () => {
      if (
        widgetIdRef.current &&
        typeof window !== "undefined" &&
        window.turnstile
      ) {
        window.turnstile.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    }
  }, [mountWidget, scriptLoaded])

  React.useEffect(() => {
    if (resetSignal === 0) return
    onTokenChangeRef.current(undefined)
    if (
      widgetIdRef.current &&
      typeof window !== "undefined" &&
      window.turnstile
    ) {
      window.turnstile.reset(widgetIdRef.current)
    }
  }, [resetSignal])

  if (!TURNSTILE_SITE_KEY) {
    return null
  }

  const displayError = error ?? widgetError

  return (
    <div className="space-y-1.5">
      <Script
        key={scriptKey}
        id="cloudflare-turnstile-api"
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => {
          setScriptError(false)
          setScriptLoaded(true)
        }}
        onError={() => {
          setScriptError(true)
          onTokenChangeRef.current(undefined)
        }}
      />

      <p className="text-sm font-medium text-foreground">
        {t("auth.common.turnstileLabel")}
      </p>

      {scriptError ? (
        <InlineAlert
          variant="warning"
          description={t("auth.common.turnstileLoadError")}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setScriptError(false)
                setScriptKey((prev) => prev + 1)
              }}
            >
              {t("common.actions.retry")}
            </Button>
          }
        />
      ) : (
        <div ref={containerRef} className="min-h-16" />
      )}

      {displayError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
        >
          <AlertCircleIcon
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0"
          />
          <span>{displayError}</span>
        </p>
      ) : null}
    </div>
  )
}
