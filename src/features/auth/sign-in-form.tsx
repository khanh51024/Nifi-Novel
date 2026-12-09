"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
  authRequest,
  type AuthProblem,
  getSafeNextPath,
  mapAccountZodErrors,
} from "@/features/auth/api"
import { AuthCard } from "@/features/auth/auth-card"
import { AuthProblemAlert } from "@/features/auth/auth-problem-alert"
import { GoogleOAuthButton } from "@/features/auth/google-oauth-button"
import { PasswordField } from "@/features/auth/password-field"
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/features/auth/turnstile-widget"
import {
  clearGuestHistorySyncSessionFlag,
  syncGuestHistory,
} from "@/features/library/sync-guest-history"
import {
  type AccountActionResponse,
  accountEndpoints,
  type SignInRequest,
} from "@/lib/contracts/account"
import { signInSchema } from "@/lib/schemas/account"

type SignInField = "email" | "password" | "captchaToken"

const FIELD_IDS: Record<SignInField, string> = {
  email: "signin-email",
  password: "signin-password",
  captchaToken: "signin-captcha",
}

export function SignInForm() {
  const searchParams = useSearchParams()
  const safeNext = getSafeNextPath(searchParams.get("next"), "/")
  const hasInvalidLink = searchParams.get("authError") === "invalid_link"

  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [captchaToken, setCaptchaToken] = React.useState<string | undefined>()
  const [turnstileReset, setTurnstileReset] = React.useState(0)

  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<SignInField, string>>
  >({})
  const [serverProblem, setServerProblem] = React.useState<AuthProblem | null>(
    null
  )
  const [submitting, setSubmitting] = React.useState(false)

  const emailRef = React.useRef<HTMLInputElement>(null)
  const passwordRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)

  const nextQuery =
    safeNext !== "/" ? `?next=${encodeURIComponent(safeNext)}` : ""

  const validateSingleField = (
    field: "email" | "password",
    nextEmail = email,
    nextPassword = password
  ): string | undefined => {
    const parsed = signInSchema.safeParse({
      email: nextEmail.trim(),
      password: nextPassword,
    })
    if (parsed.success) return undefined
    const mapped = mapAccountZodErrors(parsed.error.issues, {
      email: nextEmail,
      password: nextPassword,
    })
    return mapped[field]
  }

  const validateAll = (): SignInRequest | null => {
    const rawValues = { email, password }
    const payload: SignInRequest = {
      email: email.trim(),
      password,
      ...(captchaToken ? { captchaToken } : {}),
    }

    const parsed = signInSchema.safeParse(payload)
    const nextErrors: Partial<Record<SignInField, string>> = parsed.success
      ? {}
      : (mapAccountZodErrors(
          parsed.error.issues,
          rawValues
        ) as Partial<Record<SignInField, string>>)

    if (isTurnstileEnabled && !captchaToken) {
      nextErrors.captchaToken = t("auth.validation.captchaRequired")
    }

    setFieldErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.email) {
        emailRef.current?.focus()
      } else if (nextErrors.password) {
        passwordRef.current?.focus()
      }
      return null
    }

    return parsed.success ? parsed.data : null
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    setServerProblem(null)
    const payload = validateAll()
    if (!payload) return

    setSubmitting(true)
    const result = await authRequest<AccountActionResponse>(
      accountEndpoints.signIn,
      {
        method: "POST",
        body: payload,
      }
    )

    if (result.ok) {
      clearGuestHistorySyncSessionFlag()
      await syncGuestHistory()
      window.location.assign(safeNext)
      return
    }

    setSubmitting(false)
    setServerProblem(result.problem)
    setTurnstileReset((prev) => prev + 1)
    requestAnimationFrame(() => alertRef.current?.focus())
  }

  const summaryErrors = (
    Object.entries(fieldErrors) as Array<[SignInField, string | undefined]>
  )
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({
      id: FIELD_IDS[field],
      message: message as string,
    }))

  return (
    <AuthCard
      title={t("auth.signIn.title")}
      description={t("auth.signIn.description")}
      topAlert={
        <>
          {hasInvalidLink ? (
            <InlineAlert
              variant="error"
              description={t("auth.signIn.invalidLinkError")}
            />
          ) : null}
          {serverProblem ? (
            <AuthProblemAlert
              problem={serverProblem}
              context="signIn"
              alertRef={alertRef}
            />
          ) : null}
        </>
      }
      errorSummary={summaryErrors.length > 1 ? summaryErrors : undefined}
      footer={
        <>
          <span>
            {t("auth.signIn.noAccountPrompt")}{" "}
            <Link
              href={`/dang-ky${nextQuery}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("auth.signIn.signUpLink")}
            </Link>
          </span>
          <Link
            href="/quen-mat-khau"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("auth.signIn.forgotPasswordLink")}
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        <GoogleOAuthButton nextPath={safeNext} disabled={submitting} />

        <div className="relative flex items-center py-1">
          <Separator className="flex-1" />
          <span className="px-3 text-xs font-medium uppercase text-muted-foreground">
            {t("auth.common.orContinueWith")}
          </span>
          <Separator className="flex-1" />
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField
            label={t("auth.common.emailLabel")}
            htmlFor={FIELD_IDS.email}
            required
            requirementHint="none"
            error={fieldErrors.email}
          >
            <TextInput
              ref={emailRef}
              id={FIELD_IDS.email}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder={t("auth.common.emailPlaceholder")}
              value={email}
              onChange={(event) => {
                const value = event.target.value
                setEmail(value)
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    email: validateSingleField("email", value, password),
                  }))
                }
              }}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  email: validateSingleField("email"),
                }))
              }
            />
          </FormField>

          <PasswordField
            inputRef={passwordRef}
            id={FIELD_IDS.password}
            name="password"
            label={t("auth.common.passwordLabel")}
            placeholder={t("auth.common.passwordPlaceholder")}
            autoComplete="current-password"
            requirementHint="none"
            value={password}
            error={fieldErrors.password}
            onChange={(event) => {
              const value = event.target.value
              setPassword(value)
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({
                  ...prev,
                  password: validateSingleField("password", email, value),
                }))
              }
            }}
            onBlur={() =>
              setFieldErrors((prev) => ({
                ...prev,
                password: validateSingleField("password"),
              }))
            }
          />

          <TurnstileWidget
            resetSignal={turnstileReset}
            error={fieldErrors.captchaToken}
            onTokenChange={(token) => {
              setCaptchaToken(token)
              if (token && fieldErrors.captchaToken) {
                setFieldErrors((prev) => ({ ...prev, captchaToken: undefined }))
              }
            }}
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            className="w-full"
          >
            {t("auth.signIn.submit")}
          </Button>
        </form>
      </div>
    </AuthCard>
  )
}
