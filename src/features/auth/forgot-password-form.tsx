"use client"

import * as React from "react"
import Link from "next/link"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  authRequest,
  type AuthProblem,
  mapAccountZodErrors,
} from "@/features/auth/api"
import { AuthCard } from "@/features/auth/auth-card"
import { AuthProblemAlert } from "@/features/auth/auth-problem-alert"
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/features/auth/turnstile-widget"
import {
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
  type ForgotPasswordRequest,
} from "@/lib/contracts/account"
import { forgotPasswordSchema } from "@/lib/schemas/account"

type ForgotField = "email" | "captchaToken"

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("")
  const [captchaToken, setCaptchaToken] = React.useState<string | undefined>()
  const [turnstileReset, setTurnstileReset] = React.useState(0)

  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<ForgotField, string>>
  >({})
  const [serverProblem, setServerProblem] = React.useState<AuthProblem | null>(
    null
  )
  const [submitting, setSubmitting] = React.useState(false)
  const [submitted, setSubmitted] = React.useState(false)

  const emailRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)
  const successRef = React.useRef<HTMLDivElement>(null)

  const validateEmailField = (nextEmail = email): string | undefined => {
    const parsed = forgotPasswordSchema.safeParse({ email: nextEmail.trim() })
    if (parsed.success) return undefined
    return mapAccountZodErrors(parsed.error.issues, { email: nextEmail }).email
  }

  const validateAll = (): ForgotPasswordRequest | null => {
    const payload: ForgotPasswordRequest = {
      email: email.trim(),
      ...(captchaToken ? { captchaToken } : {}),
    }

    const parsed = forgotPasswordSchema.safeParse(payload)
    const nextErrors: Partial<Record<ForgotField, string>> = parsed.success
      ? {}
      : (mapAccountZodErrors(parsed.error.issues, {
          email,
        }) as Partial<Record<ForgotField, string>>)

    if (isTurnstileEnabled && !captchaToken) {
      nextErrors.captchaToken = t("auth.validation.captchaRequired")
    }

    setFieldErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.email) {
        emailRef.current?.focus()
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
      accountEndpoints.forgotPassword,
      {
        method: "POST",
        body: payload,
      }
    )
    setSubmitting(false)

    if (result.ok) {
      setSubmitted(true)
      requestAnimationFrame(() => successRef.current?.focus())
      return
    }

    setServerProblem(result.problem)
    setTurnstileReset((prev) => prev + 1)
    requestAnimationFrame(() => alertRef.current?.focus())
  }

  return (
    <AuthCard
      title={t("auth.forgotPassword.title")}
      description={t("auth.forgotPassword.description")}
      topAlert={
        serverProblem ? (
          <AuthProblemAlert problem={serverProblem} alertRef={alertRef} />
        ) : null
      }
      footer={
        <Link
          href={accountPaths.signIn}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t("auth.common.backToSignIn")}
        </Link>
      }
    >
      {submitted ? (
        <div ref={successRef} tabIndex={-1} className="space-y-4 outline-none">
          <InlineAlert
            variant="success"
            title={t("auth.forgotPassword.successTitle")}
            description={t("auth.forgotPassword.successDescription")}
          />
          <Button asChild variant="primary" size="lg" className="w-full">
            <Link href={accountPaths.signIn}>
              {t("auth.common.backToSignIn")}
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField
            label={t("auth.common.emailLabel")}
            htmlFor="forgot-email"
            required
            requirementHint="none"
            error={fieldErrors.email}
          >
            <TextInput
              ref={emailRef}
              id="forgot-email"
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
                    email: validateEmailField(value),
                  }))
                }
              }}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  email: validateEmailField(),
                }))
              }
            />
          </FormField>

          <TurnstileWidget
            resetSignal={turnstileReset}
            error={fieldErrors.captchaToken}
            onTokenChange={(token) => {
              setCaptchaToken(token)
              if (token && fieldErrors.captchaToken) {
                setFieldErrors((prev) => ({
                  ...prev,
                  captchaToken: undefined,
                }))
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
            {t("auth.forgotPassword.submit")}
          </Button>
        </form>
      )}
    </AuthCard>
  )
}
