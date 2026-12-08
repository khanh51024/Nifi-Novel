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
  validateConfirmPassword,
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
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
  type SignUpRequest,
} from "@/lib/contracts/account"
import { signUpSchema } from "@/lib/schemas/account"

type SignUpField = "email" | "password" | "confirmPassword" | "captchaToken"

const FIELD_IDS: Record<SignUpField, string> = {
  email: "signup-email",
  password: "signup-password",
  confirmPassword: "signup-confirm-password",
  captchaToken: "signup-captcha",
}

export function SignUpForm() {
  const searchParams = useSearchParams()
  const safeNext = getSafeNextPath(searchParams.get("next"), "/")
  const nextQuery =
    safeNext !== "/" ? `?next=${encodeURIComponent(safeNext)}` : ""

  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [captchaToken, setCaptchaToken] = React.useState<string | undefined>()
  const [turnstileReset, setTurnstileReset] = React.useState(0)

  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<SignUpField, string>>
  >({})
  const [serverProblem, setServerProblem] = React.useState<AuthProblem | null>(
    null
  )
  const [submitting, setSubmitting] = React.useState(false)
  const [submitted, setSubmitted] = React.useState(false)

  const emailRef = React.useRef<HTMLInputElement>(null)
  const passwordRef = React.useRef<HTMLInputElement>(null)
  const confirmRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)
  const successRef = React.useRef<HTMLDivElement>(null)

  const validateSchemaField = (
    field: "email" | "password",
    nextEmail = email,
    nextPassword = password
  ): string | undefined => {
    const parsed = signUpSchema.safeParse({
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

  const validateAll = (): SignUpRequest | null => {
    const payload: SignUpRequest = {
      email: email.trim(),
      password,
      ...(captchaToken ? { captchaToken } : {}),
    }

    const parsed = signUpSchema.safeParse(payload)
    const nextErrors: Partial<Record<SignUpField, string>> = parsed.success
      ? {}
      : (mapAccountZodErrors(parsed.error.issues, {
          email,
          password,
        }) as Partial<Record<SignUpField, string>>)

    const confirmError = validateConfirmPassword(password, confirmPassword)
    if (confirmError) {
      nextErrors.confirmPassword = confirmError
    }

    if (isTurnstileEnabled && !captchaToken) {
      nextErrors.captchaToken = t("auth.validation.captchaRequired")
    }

    setFieldErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.email) {
        emailRef.current?.focus()
      } else if (nextErrors.password) {
        passwordRef.current?.focus()
      } else if (nextErrors.confirmPassword) {
        confirmRef.current?.focus()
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
      accountEndpoints.signUp,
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

  const summaryErrors = (
    Object.entries(fieldErrors) as Array<[SignUpField, string | undefined]>
  )
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({
      id: FIELD_IDS[field],
      message: message as string,
    }))

  return (
    <AuthCard
      title={t("auth.signUp.title")}
      description={t("auth.signUp.description")}
      topAlert={
        serverProblem ? (
          <AuthProblemAlert problem={serverProblem} alertRef={alertRef} />
        ) : null
      }
      errorSummary={
        !submitted && summaryErrors.length > 1 ? summaryErrors : undefined
      }
      footer={
        <span>
          {t("auth.signUp.hasAccountPrompt")}{" "}
          <Link
            href={`${accountPaths.signIn}${nextQuery}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("auth.signUp.signInLink")}
          </Link>
        </span>
      }
    >
      {submitted ? (
        <div ref={successRef} tabIndex={-1} className="space-y-4 outline-none">
          <InlineAlert
            variant="success"
            title={t("auth.signUp.successTitle")}
            description={t("auth.signUp.successDescription")}
          />
          <Button asChild variant="primary" size="lg" className="w-full">
            <Link href={`${accountPaths.signIn}${nextQuery}`}>
              {t("auth.common.backToSignIn")}
            </Link>
          </Button>
        </div>
      ) : (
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
                      email: validateSchemaField("email", value, password),
                    }))
                  }
                }}
                onBlur={() =>
                  setFieldErrors((prev) => ({
                    ...prev,
                    email: validateSchemaField("email"),
                  }))
                }
              />
            </FormField>

            <PasswordField
              inputRef={passwordRef}
              id={FIELD_IDS.password}
              name="password"
              label={t("auth.common.passwordLabel")}
              hint={t("auth.common.newPasswordHint")}
              placeholder={t("auth.common.newPasswordPlaceholder")}
              autoComplete="new-password"
              requirementHint="none"
              value={password}
              error={fieldErrors.password}
              onChange={(event) => {
                const value = event.target.value
                setPassword(value)
                setFieldErrors((prev) => ({
                  ...prev,
                  password: prev.password
                    ? validateSchemaField("password", email, value)
                    : undefined,
                  confirmPassword: prev.confirmPassword
                    ? validateConfirmPassword(value, confirmPassword)
                    : undefined,
                }))
              }}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  password: validateSchemaField("password"),
                }))
              }
            />

            <PasswordField
              inputRef={confirmRef}
              id={FIELD_IDS.confirmPassword}
              name="confirmPassword"
              label={t("auth.common.confirmPasswordLabel")}
              placeholder={t("auth.common.confirmPasswordPlaceholder")}
              autoComplete="new-password"
              requirementHint="none"
              value={confirmPassword}
              error={fieldErrors.confirmPassword}
              onChange={(event) => {
                const value = event.target.value
                setConfirmPassword(value)
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    confirmPassword: validateConfirmPassword(password, value),
                  }))
                }
              }}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  confirmPassword: validateConfirmPassword(
                    password,
                    confirmPassword
                  ),
                }))
              }
            />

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
              {t("auth.signUp.submit")}
            </Button>
          </form>
        </div>
      )}
    </AuthCard>
  )
}
