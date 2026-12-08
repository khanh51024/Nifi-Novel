"use client"

import * as React from "react"
import Link from "next/link"

import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  authRequest,
  type AuthProblem,
  mapAccountZodErrors,
  validateConfirmPassword,
} from "@/features/auth/api"
import { AuthCard } from "@/features/auth/auth-card"
import { AuthProblemAlert } from "@/features/auth/auth-problem-alert"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { PasswordField } from "@/features/auth/password-field"
import {
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
  type ResetPasswordRequest,
} from "@/lib/contracts/account"
import { resetPasswordSchema } from "@/lib/schemas/account"

type ResetField = "password" | "confirmPassword"

const FIELD_IDS: Record<ResetField, string> = {
  password: "reset-password",
  confirmPassword: "reset-confirm-password",
}

type HashTokenSnapshot = {
  checked: boolean
  tokenHash: string | null
}

const SERVER_HASH_SNAPSHOT: HashTokenSnapshot = {
  checked: false,
  tokenHash: null,
}

function createHashTokenStore() {
  let snapshot: HashTokenSnapshot = SERVER_HASH_SNAPSHOT
  const listeners = new Set<() => void>()

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => SERVER_HASH_SNAPSHOT,
    captureFromHash: () => {
      const rawHash = window.location.hash.replace(/^#/, "")
      const hashParams = new URLSearchParams(rawHash)
      const extracted = hashParams.get("tokenHash")?.trim() || null

      if (extracted) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`
        )
      }

      const nextToken = snapshot.tokenHash ?? extracted
      if (!snapshot.checked || snapshot.tokenHash !== nextToken) {
        snapshot = { checked: true, tokenHash: nextToken }
        for (const listener of listeners) listener()
      }
    },
  }
}

export function ResetPasswordForm() {
  const [tokenStore] = React.useState(createHashTokenStore)
  const { checked: checkedHash, tokenHash } = React.useSyncExternalStore(
    tokenStore.subscribe,
    tokenStore.getSnapshot,
    tokenStore.getServerSnapshot
  )

  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<ResetField, string>>
  >({})
  const [serverProblem, setServerProblem] = React.useState<AuthProblem | null>(
    null
  )
  const [submitting, setSubmitting] = React.useState(false)
  const [submitted, setSubmitted] = React.useState(false)

  const passwordRef = React.useRef<HTMLInputElement>(null)
  const confirmRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)
  const successRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    tokenStore.captureFromHash()
    const handleHashChange = () => tokenStore.captureFromHash()
    window.addEventListener("hashchange", handleHashChange)
    return () => window.removeEventListener("hashchange", handleHashChange)
  }, [tokenStore])

  const validatePasswordField = (nextPassword = password): string | undefined => {
    if (!tokenHash) return undefined
    const parsed = resetPasswordSchema.safeParse({
      tokenHash,
      password: nextPassword,
    })
    if (parsed.success) return undefined
    return mapAccountZodErrors(parsed.error.issues, {
      tokenHash,
      password: nextPassword,
    }).password
  }

  const validateAll = (): ResetPasswordRequest | null => {
    if (!tokenHash) return null

    const parsed = resetPasswordSchema.safeParse({
      tokenHash,
      password,
    })
    const nextErrors: Partial<Record<ResetField, string>> = {}

    if (!parsed.success) {
      const mapped = mapAccountZodErrors(parsed.error.issues, {
        tokenHash,
        password,
      })
      if (mapped.password) {
        nextErrors.password = mapped.password
      }
    }

    const confirmError = validateConfirmPassword(password, confirmPassword)
    if (confirmError) {
      nextErrors.confirmPassword = confirmError
    }

    setFieldErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.password) {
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
      accountEndpoints.resetPassword,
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
    requestAnimationFrame(() => alertRef.current?.focus())
  }

  if (!checkedHash) {
    return <AuthCardSkeleton />
  }

  const summaryErrors = (
    Object.entries(fieldErrors) as Array<[ResetField, string | undefined]>
  )
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({
      id: FIELD_IDS[field],
      message: message as string,
    }))

  return (
    <AuthCard
      title={t("auth.resetPassword.title")}
      description={t("auth.resetPassword.description")}
      topAlert={
        serverProblem ? (
          <AuthProblemAlert
            problem={serverProblem}
            context="resetPassword"
            alertRef={alertRef}
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/quen-mat-khau">
                  {t("auth.resetPassword.requestNewLink")}
                </Link>
              </Button>
            }
          />
        ) : null
      }
      errorSummary={
        !submitted && summaryErrors.length > 1 ? summaryErrors : undefined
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
            title={t("auth.resetPassword.successTitle")}
            description={t("auth.resetPassword.successDescription")}
          />
          <Button asChild variant="primary" size="lg" className="w-full">
            <Link href={accountPaths.signIn}>
              {t("auth.common.backToSignIn")}
            </Link>
          </Button>
        </div>
      ) : !tokenHash ? (
        <div className="space-y-4">
          <InlineAlert
            variant="warning"
            title={t("auth.resetPassword.missingTokenTitle")}
            description={t("auth.resetPassword.missingTokenDescription")}
          />
          <Button asChild variant="primary" size="lg" className="w-full">
            <Link href="/quen-mat-khau">
              {t("auth.resetPassword.requestNewLink")}
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <PasswordField
            inputRef={passwordRef}
            id={FIELD_IDS.password}
            name="password"
            label={t("auth.common.newPasswordLabel")}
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
                  ? validatePasswordField(value)
                  : undefined,
                confirmPassword: prev.confirmPassword
                  ? validateConfirmPassword(value, confirmPassword)
                  : undefined,
              }))
            }}
            onBlur={() =>
              setFieldErrors((prev) => ({
                ...prev,
                password: validatePasswordField(),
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

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            className="w-full"
          >
            {t("auth.resetPassword.submit")}
          </Button>
        </form>
      )}
    </AuthCard>
  )
}
