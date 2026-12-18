"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  SendIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { FormErrorSummary, FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/features/auth/turnstile-widget"
import {
  takedownEmailSchema,
  takedownInputSchema,
  takedownUrlSchema,
} from "@/lib/schemas/takedown"

import { submitTakedownRequest, TakedownApiError } from "./takedown-api"

type TakedownFieldName =
  | "name"
  | "email"
  | "url"
  | "description"
  | "truthConfirmed"
  | "turnstile"

type TakedownFormErrors = Partial<Record<TakedownFieldName, string>>

interface TakedownFormValues {
  name: string
  email: string
  url: string
  description: string
  truthConfirmed: boolean
}

const INITIAL_VALUES: TakedownFormValues = {
  name: "",
  email: "",
  url: "",
  description: "",
  truthConfirmed: false,
}

const FIELD_DOM_IDS: Record<TakedownFieldName, string> = {
  name: "takedown-name",
  email: "takedown-email",
  url: "takedown-url",
  description: "takedown-description",
  truthConfirmed: "takedown-truth-confirmed",
  turnstile: "takedown-turnstile",
}

const FALLBACK_ORIGIN = "https://nifinovel.com"
const NOVEL_PATH_PATTERN = /^\/truyen\/[^/]+(?:\/chuong-[1-9]\d*)?\/?$/

const emptySubscribe = () => () => {}

function useSiteOrigin(): string {
  return React.useSyncExternalStore(
    emptySubscribe,
    () =>
      typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : FALLBACK_ORIGIN,
    () => FALLBACK_ORIGIN
  )
}

function useIsHydrated(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

function validateTakedownField(
  field: TakedownFieldName,
  values: TakedownFormValues,
  turnstileToken: string | undefined,
  siteOrigin: string
): string | undefined {
  switch (field) {
    case "name": {
      const trimmed = values.name.trim()
      const len = [...trimmed].length
      if (len === 0) return t("takedown.validation.nameRequired")
      if (len > 100) return t("takedown.validation.nameTooLong")
      return undefined
    }
    case "email": {
      const trimmed = values.email.trim()
      if (trimmed.length === 0) return t("takedown.validation.emailRequired")
      if (!takedownEmailSchema.safeParse(trimmed).success) {
        return t("takedown.validation.emailInvalid")
      }
      return undefined
    }
    case "url": {
      const trimmed = values.url.trim()
      if (trimmed.length === 0) return t("takedown.validation.urlRequired")
      if (!takedownUrlSchema.safeParse(trimmed).success) {
        return t("takedown.validation.urlInvalid", { origin: siteOrigin })
      }
      try {
        const parsed = new URL(trimmed)
        if (
          parsed.username ||
          parsed.password ||
          parsed.origin !== siteOrigin ||
          !NOVEL_PATH_PATTERN.test(parsed.pathname)
        ) {
          return t("takedown.validation.urlInvalid", { origin: siteOrigin })
        }
      } catch {
        return t("takedown.validation.urlInvalid", { origin: siteOrigin })
      }
      return undefined
    }
    case "description": {
      const trimmed = values.description.trim()
      const len = [...trimmed].length
      if (len < 20) return t("takedown.validation.descriptionTooShort")
      if (len > 5000) return t("takedown.validation.descriptionTooLong")
      return undefined
    }
    case "truthConfirmed": {
      if (!values.truthConfirmed) {
        return t("takedown.validation.truthRequired")
      }
      return undefined
    }
    case "turnstile": {
      if (isTurnstileEnabled && !turnstileToken) {
        return t("takedown.validation.turnstileRequired")
      }
      return undefined
    }
  }
}

export function TakedownForm() {
  const siteOrigin = useSiteOrigin()
  const isHydrated = useIsHydrated()
  const confirmationHeadingRef = React.useRef<HTMLHeadingElement>(null)

  const [values, setValues] = React.useState<TakedownFormValues>(INITIAL_VALUES)
  const valuesRef = React.useRef<TakedownFormValues>(INITIAL_VALUES)
  const [touched, setTouched] = React.useState<
    Partial<Record<TakedownFieldName, boolean>>
  >({})
  const [errors, setErrors] = React.useState<TakedownFormErrors>({})
  const [turnstileToken, setTurnstileToken] = React.useState<
    string | undefined
  >(undefined)
  const [turnstileResetSignal, setTurnstileResetSignal] = React.useState(0)
  const [submitAlert, setSubmitAlert] = React.useState<{
    variant: "error" | "warning"
    message: string
  } | null>(null)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [submitted, setSubmitted] = React.useState(false)

  React.useEffect(() => {
    if (submitted) {
      confirmationHeadingRef.current?.focus()
    }
  }, [submitted])

  const focusFirstError = React.useCallback((nextErrors: TakedownFormErrors) => {
    const order: TakedownFieldName[] = [
      "name",
      "email",
      "url",
      "description",
      "truthConfirmed",
      "turnstile",
    ]
    for (const field of order) {
      if (nextErrors[field]) {
        const el = document.getElementById(FIELD_DOM_IDS[field])
        if (el instanceof HTMLElement) {
          el.focus()
          el.scrollIntoView({ behavior: "smooth", block: "center" })
        }
        break
      }
    }
  }, [])

  const updateField = <K extends keyof TakedownFormValues>(
    field: K,
    nextValue: TakedownFormValues[K]
  ) => {
    const nextValues = { ...valuesRef.current, [field]: nextValue }
    valuesRef.current = nextValues
    setValues((prev) => ({ ...prev, [field]: nextValue }))
    setSubmitAlert(null)

    if (touched[field] || errors[field]) {
      const err = validateTakedownField(
        field,
        nextValues,
        turnstileToken,
        siteOrigin
      )
      setErrors((prev) => {
        const next = { ...prev }
        if (err) {
          next[field] = err
        } else {
          delete next[field]
        }
        return next
      })
    }
  }

  const handleBlur = (field: TakedownFieldName) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
    const err = validateTakedownField(
      field,
      valuesRef.current,
      turnstileToken,
      siteOrigin
    )
    setErrors((prev) => {
      const next = { ...prev }
      if (err) {
        next[field] = err
      } else {
        delete next[field]
      }
      return next
    })
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    setSubmitAlert(null)

    const fieldsToCheck: TakedownFieldName[] = [
      "name",
      "email",
      "url",
      "description",
      "truthConfirmed",
      ...(isTurnstileEnabled ? (["turnstile"] as const) : []),
    ]

    const currentValues = valuesRef.current

    const nextErrors: TakedownFormErrors = {}
    for (const field of fieldsToCheck) {
      const err = validateTakedownField(
        field,
        currentValues,
        turnstileToken,
        siteOrigin
      )
      if (err) {
        nextErrors[field] = err
      }
    }

    setErrors(nextErrors)
    setTouched({
      name: true,
      email: true,
      url: true,
      description: true,
      truthConfirmed: true,
      turnstile: isTurnstileEnabled,
    })

    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors)
      return
    }

    const candidate = {
      name: currentValues.name.trim(),
      email: currentValues.email.trim(),
      url: currentValues.url.trim(),
      novelId: null,
      description: currentValues.description.trim(),
      truthConfirmed: true as const,
      turnstileToken: isTurnstileEnabled ? (turnstileToken ?? "") : "",
    }

    const parsed = takedownInputSchema.safeParse(candidate)
    if (!parsed.success) {
      setSubmitAlert({
        variant: "error",
        message: t("errors.VALIDATION_FAILED"),
      })
      return
    }

    setIsSubmitting(true)
    try {
      await submitTakedownRequest(parsed.data)
      valuesRef.current = INITIAL_VALUES
      setValues(INITIAL_VALUES)
      setErrors({})
      setTouched({})
      setTurnstileToken(undefined)
      setSubmitAlert(null)
      setSubmitted(true)
    } catch (err) {
      if (err instanceof TakedownApiError) {
        if (err.status === 403 || err.problem.code === "FORBIDDEN") {
          setTurnstileToken(undefined)
          setTurnstileResetSignal((prev) => prev + 1)
          const msg = t("takedown.errors.turnstile")
          setErrors((prev) => ({ ...prev, turnstile: msg }))
          setSubmitAlert({ variant: "error", message: msg })
          notify.error(msg, { id: "takedown-turnstile" })
        } else if (err.status === 429 || err.problem.code === "RATE_LIMITED") {
          const msg = t("takedown.errors.rateLimited")
          setSubmitAlert({ variant: "warning", message: msg })
          notify.warning(msg, { id: "takedown-rate-limited" })
        } else if (
          err.status === 400 ||
          err.problem.code === "VALIDATION_FAILED"
        ) {
          const fieldUrlErr =
            err.fieldErrors.url ?? t("takedown.errors.validationUrl")
          setErrors((prev) => ({
            ...prev,
            ...(Object.keys(err.fieldErrors).length > 0
              ? (err.fieldErrors as TakedownFormErrors)
              : { url: fieldUrlErr }),
          }))
          setSubmitAlert({
            variant: "error",
            message: err.problem.detail ?? fieldUrlErr,
          })
        } else {
          setSubmitAlert({ variant: "error", message: err.message })
          notify.error(err.message, { requestId: err.problem.requestId })
        }
      } else {
        const fallback = t("takedown.errors.generic")
        setSubmitAlert({ variant: "error", message: fallback })
        notify.error(fallback)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <Card>
        <CardContent className="space-y-5 p-6 sm:p-8">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            <div
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-success-bg text-success-text"
            >
              <CheckCircle2Icon className="size-6" />
            </div>
            <div className="space-y-1">
              <h2
                ref={confirmationHeadingRef}
                tabIndex={-1}
                className="font-heading text-xl font-bold tracking-tight text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {t("takedown.confirmation.title")}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("takedown.confirmation.description")}
              </p>
            </div>
          </div>

          <InlineAlert
            variant="info"
            description={t("takedown.confirmation.privacyNote")}
          />

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="outline">
              <Link href="/ban-quyen">
                <ArrowLeftIcon aria-hidden="true" className="size-4" />
                <span>{t("takedown.confirmation.backPolicy")}</span>
              </Link>
            </Button>
            <Button asChild variant="primary">
              <Link href="/">{t("takedown.confirmation.backHome")}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const errorSummaryList = (
    Object.entries(errors) as Array<[TakedownFieldName, string | undefined]>
  )
    .filter((entry): entry is [TakedownFieldName, string] => Boolean(entry[1]))
    .map(([field, message]) => ({
      id: FIELD_DOM_IDS[field],
      message,
    }))

  const truthErrorId = errors.truthConfirmed
    ? `${FIELD_DOM_IDS.truthConfirmed}-error`
    : undefined

  return (
    <Card>
      <CardContent className="p-5 sm:p-7">
        <form
          data-hydrated={isHydrated ? "true" : undefined}
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-5"
          noValidate
        >
          <InlineAlert
            variant="info"
            description={t("takedown.priorityNote")}
          />

          {submitAlert ? (
            <InlineAlert
              variant={submitAlert.variant}
              description={submitAlert.message}
            />
          ) : null}

          <FormErrorSummary errors={errorSummaryList} />

          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label={t("takedown.fields.name.label")}
              htmlFor={FIELD_DOM_IDS.name}
              required
              hint={t("takedown.fields.name.hint")}
              error={errors.name}
              counter={{ current: [...values.name.trim()].length, max: 100 }}
            >
              <TextInput
                id={FIELD_DOM_IDS.name}
                value={values.name}
                maxLength={120}
                autoComplete="name"
                disabled={isSubmitting}
                placeholder={t("takedown.fields.name.placeholder")}
                onChange={(event) => updateField("name", event.target.value)}
                onBlur={() => handleBlur("name")}
              />
            </FormField>

            <FormField
              label={t("takedown.fields.email.label")}
              htmlFor={FIELD_DOM_IDS.email}
              required
              hint={t("takedown.fields.email.hint")}
              error={errors.email}
            >
              <TextInput
                id={FIELD_DOM_IDS.email}
                type="email"
                inputMode="email"
                autoComplete="email"
                value={values.email}
                maxLength={320}
                disabled={isSubmitting}
                placeholder={t("takedown.fields.email.placeholder")}
                onChange={(event) => updateField("email", event.target.value)}
                onBlur={() => handleBlur("email")}
              />
            </FormField>
          </div>

          <FormField
            label={t("takedown.fields.url.label")}
            htmlFor={FIELD_DOM_IDS.url}
            required
            hint={t("takedown.fields.url.hint", { origin: siteOrigin })}
            error={errors.url}
            counter={{ current: values.url.trim().length, max: 500 }}
          >
            <TextInput
              id={FIELD_DOM_IDS.url}
              type="url"
              inputMode="url"
              autoComplete="url"
              value={values.url}
              maxLength={500}
              disabled={isSubmitting}
              placeholder={t("takedown.fields.url.placeholder", {
                origin: siteOrigin,
              })}
              onChange={(event) => updateField("url", event.target.value)}
              onBlur={() => handleBlur("url")}
            />
          </FormField>

          <FormField
            label={t("takedown.fields.description.label")}
            htmlFor={FIELD_DOM_IDS.description}
            required
            hint={t("takedown.fields.description.hint")}
            error={errors.description}
            counter={{
              current: [...values.description.trim()].length,
              max: 5000,
            }}
          >
            <Textarea
              id={FIELD_DOM_IDS.description}
              rows={6}
              value={values.description}
              maxLength={5200}
              disabled={isSubmitting}
              placeholder={t("takedown.fields.description.placeholder")}
              onChange={(event) =>
                updateField("description", event.target.value)
              }
              onBlur={() => handleBlur("description")}
            />
          </FormField>

          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start gap-3">
              <Checkbox
                id={FIELD_DOM_IDS.truthConfirmed}
                checked={values.truthConfirmed}
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.truthConfirmed) || undefined}
                aria-describedby={truthErrorId}
                aria-required="true"
                className="mt-0.5"
                onCheckedChange={(checked) => {
                  const next = checked === true
                  setTouched((prev) => ({ ...prev, truthConfirmed: true }))
                  updateField("truthConfirmed", next)
                }}
              />
              <Label
                htmlFor={FIELD_DOM_IDS.truthConfirmed}
                className="cursor-pointer text-sm leading-relaxed font-normal text-foreground"
              >
                <span>{t("takedown.fields.truthConfirmed.label")}</span>{" "}
                <span className="text-muted-foreground">
                  {t("common.form.requiredMark")}
                </span>
              </Label>
            </div>

            {errors.truthConfirmed ? (
              <p
                id={truthErrorId}
                role="alert"
                className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
              >
                <AlertCircleIcon
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0"
                />
                <span>{errors.truthConfirmed}</span>
              </p>
            ) : null}
          </div>

          <div id={FIELD_DOM_IDS.turnstile} tabIndex={-1} className="outline-none">
            <TurnstileWidget
              onTokenChange={(token) => {
                setTurnstileToken(token)
                if (token && errors.turnstile) {
                  setErrors((prev) => {
                    const next = { ...prev }
                    delete next.turnstile
                    return next
                  })
                }
              }}
              resetSignal={turnstileResetSignal}
              error={errors.turnstile}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheckIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <span>{t("takedown.subtitle")}</span>
            </p>

            <Button
              type="submit"
              variant="primary"
              disabled={isSubmitting}
              onMouseDown={(event) => {
                event.preventDefault()
              }}
              className="min-w-48"
            >
              {isSubmitting ? (
                <>
                  <Spinner size="sm" />
                  <span>{t("common.actions.loading")}</span>
                </>
              ) : (
                <>
                  <SendIcon aria-hidden="true" className="size-4" />
                  <span>{t("takedown.submitButton")}</span>
                </>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
