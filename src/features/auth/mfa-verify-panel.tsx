"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { RefreshCwIcon, ShieldCheckIcon } from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  authRequest,
  type AuthProblem,
  getSafeNextPath,
  mapAccountZodErrors,
  redirectToSignIn,
} from "@/features/auth/api"
import { AuthCard } from "@/features/auth/auth-card"
import { AuthProblemAlert } from "@/features/auth/auth-problem-alert"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import {
  clearGuestHistorySyncSessionFlag,
  syncGuestHistory,
} from "@/features/library/sync-guest-history"
import {
  accountEndpoints,
  type MfaChallengeResponse,
  type MfaFactor,
  type MfaStatusResponse,
  type MfaVerifyResponse,
} from "@/lib/contracts/account"
import { mfaVerifySchema } from "@/lib/schemas/account"

export function MfaVerifyPanel() {
  const searchParams = useSearchParams()
  const safeNext = getSafeNextPath(searchParams.get("next"), "/")
  const nextQuery =
    safeNext !== "/" ? `?next=${encodeURIComponent(safeNext)}` : ""

  const [statusLoading, setStatusLoading] = React.useState(true)
  const [statusError, setStatusError] = React.useState<AuthProblem | null>(null)
  const [mfaStatus, setMfaStatus] = React.useState<MfaStatusResponse | null>(
    null
  )
  const [reloadKey, setReloadKey] = React.useState(0)

  const [selectedFactorId, setSelectedFactorId] = React.useState<string>("")
  const [challengeId, setChallengeId] = React.useState<string | null>(null)
  const [challenging, setChallenging] = React.useState(false)

  const [code, setCode] = React.useState("")
  const [codeError, setCodeError] = React.useState<string | undefined>()
  const [actionProblem, setActionProblem] = React.useState<AuthProblem | null>(
    null
  )
  const [verifying, setVerifying] = React.useState(false)

  const codeRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)

  const requestChallenge = React.useCallback(async (factorId: string) => {
    setChallenging(true)
    setActionProblem(null)

    const result = await authRequest<MfaChallengeResponse>(
      accountEndpoints.mfaChallenge,
      {
        method: "POST",
        body: { factorId },
      }
    )

    setChallenging(false)

    if (!result.ok) {
      if (result.problem.code === "UNAUTHENTICATED") {
        redirectToSignIn()
        return
      }
      setChallengeId(null)
      setActionProblem(result.problem)
      return
    }

    setChallengeId(result.data.challengeId)
  }, [])

  const handleRetryStatus = () => {
    setStatusLoading(true)
    setStatusError(null)
    setReloadKey((prev) => prev + 1)
  }

  React.useEffect(() => {
    let cancelled = false

    async function load() {
      const result = await authRequest<MfaStatusResponse>(
        accountEndpoints.mfaStatus,
        { method: "GET" }
      )
      if (cancelled) return

      if (!result.ok) {
        if (result.problem.code === "UNAUTHENTICATED") {
          redirectToSignIn()
          return
        }
        setStatusLoading(false)
        setStatusError(result.problem)
        return
      }

      setMfaStatus(result.data)
      setStatusError(null)
      setStatusLoading(false)

      const verified = result.data.factors.filter(
        (factor) => factor.status === "verified"
      )
      if (result.data.aal !== "aal2" && verified.length > 0) {
        const firstId = verified[0].id
        setSelectedFactorId(firstId)

        const challengeResult = await authRequest<MfaChallengeResponse>(
          accountEndpoints.mfaChallenge,
          { method: "POST", body: { factorId: firstId } }
        )
        if (cancelled) return

        if (!challengeResult.ok) {
          if (challengeResult.problem.code === "UNAUTHENTICATED") {
            redirectToSignIn()
            return
          }
          setChallengeId(null)
          setActionProblem(challengeResult.problem)
          return
        }

        setChallengeId(challengeResult.data.challengeId)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const verifiedFactors: MfaFactor[] = React.useMemo(
    () =>
      (mfaStatus?.factors ?? []).filter(
        (factor) => factor.status === "verified"
      ),
    [mfaStatus]
  )

  const validateCodeField = (
    nextCode = code,
    factorId = selectedFactorId,
    activeChallengeId = challengeId
  ): string | undefined => {
    if (!nextCode.trim()) {
      return t("auth.validation.totpCodeRequired")
    }
    if (!/^\d{6}$/.test(nextCode.trim())) {
      return t("auth.validation.totpCodeInvalid")
    }
    if (factorId && activeChallengeId) {
      const parsed = mfaVerifySchema.safeParse({
        factorId,
        challengeId: activeChallengeId,
        code: nextCode.trim(),
      })
      if (!parsed.success) {
        return mapAccountZodErrors(parsed.error.issues, { code: nextCode }).code
      }
    }
    return undefined
  }

  const handleFactorChange = (factorId: string) => {
    setSelectedFactorId(factorId)
    setCode("")
    setCodeError(undefined)
    void requestChallenge(factorId)
  }

  const handleVerifySubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault()
    if (verifying || challenging) return

    setActionProblem(null)
    const trimmedCode = code.trim()
    const errorMsg = validateCodeField(trimmedCode)
    if (errorMsg) {
      setCodeError(errorMsg)
      codeRef.current?.focus()
      return
    }

    if (!selectedFactorId || !challengeId) {
      if (selectedFactorId) {
        await requestChallenge(selectedFactorId)
      }
      return
    }

    const parsed = mfaVerifySchema.safeParse({
      factorId: selectedFactorId,
      challengeId,
      code: trimmedCode,
    })
    if (!parsed.success) {
      const mapped = mapAccountZodErrors(parsed.error.issues, {
        code: trimmedCode,
      })
      setCodeError(mapped.code ?? t("auth.validation.totpCodeInvalid"))
      codeRef.current?.focus()
      return
    }

    setVerifying(true)
    const result = await authRequest<MfaVerifyResponse>(
      accountEndpoints.mfaVerify,
      {
        method: "POST",
        body: parsed.data,
      }
    )

    if (result.ok) {
      notify.success(t("auth.mfa.verifySuccess"))
      clearGuestHistorySyncSessionFlag()
      await syncGuestHistory()
      window.location.assign(safeNext)
      return
    }

    setVerifying(false)
    if (result.problem.code === "UNAUTHENTICATED") {
      redirectToSignIn()
      return
    }

    setActionProblem(result.problem)
    requestAnimationFrame(() => alertRef.current?.focus())
  }

  if (statusLoading) {
    return (
      <AuthCard
        title={t("auth.mfa.title")}
        description={t("auth.mfa.description")}
      >
        <LoadingState
          stage="spinner"
          label={t("auth.mfa.checking")}
          skeleton={<AuthCardSkeleton />}
        />
      </AuthCard>
    )
  }

  if (statusError) {
    return (
      <AuthCard
        title={t("auth.mfa.title")}
        description={t("auth.mfa.description")}
      >
        <ErrorState
          code={statusError.code}
          requestId={statusError.requestId}
          retryAfter={statusError.retryAfter}
          onRetry={handleRetryStatus}
        />
      </AuthCard>
    )
  }

  if (mfaStatus?.aal === "aal2") {
    return (
      <AuthCard
        title={t("auth.mfa.title")}
        description={t("auth.mfa.description")}
        footer={
          <Link
            href="/me/bao-mat"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("auth.mfa.manageLink")}
          </Link>
        }
      >
        <InlineAlert
          variant="success"
          title={t("auth.mfa.alreadyVerifiedTitle")}
          description={t("auth.mfa.alreadyVerifiedDesc")}
        />
        <Button
          type="button"
          variant="primary"
          size="lg"
          className="w-full"
          onClick={() => window.location.assign(safeNext)}
        >
          <ShieldCheckIcon aria-hidden="true" className="size-4" />
          <span>{t("auth.mfa.continueAction")}</span>
        </Button>
      </AuthCard>
    )
  }

  if (verifiedFactors.length === 0) {
    return (
      <AuthCard
        title={t("auth.mfa.title")}
        description={t("auth.mfa.description")}
        footer={
          <Link
            href="/"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("auth.common.backToHome")}
          </Link>
        }
      >
        <InlineAlert
          variant="warning"
          title={t("auth.mfa.noFactorTitle")}
          description={t("auth.mfa.noFactorDesc")}
        />
        <Button asChild variant="primary" size="lg" className="w-full">
          <Link href={`/me/bao-mat${nextQuery}`}>{t("auth.mfa.goToSetup")}</Link>
        </Button>
      </AuthCard>
    )
  }

  const activeFactor =
    verifiedFactors.find((factor) => factor.id === selectedFactorId) ??
    verifiedFactors[0]

  return (
    <AuthCard
      title={t("auth.mfa.title")}
      description={t("auth.mfa.description")}
      topAlert={
        actionProblem ? (
          <AuthProblemAlert
            problem={actionProblem}
            context="mfa"
            alertRef={alertRef}
          />
        ) : null
      }
      footer={
        <>
          <Link
            href="/me/bao-mat"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("auth.mfa.manageLink")}
          </Link>
          <Link
            href="/"
            className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("auth.common.backToHome")}
          </Link>
        </>
      }
    >
      <form onSubmit={handleVerifySubmit} noValidate className="space-y-4">
        {verifiedFactors.length > 1 ? (
          <FormField label={t("auth.mfa.factorLabel")} htmlFor="mfa-factor">
            <Select
              value={selectedFactorId}
              onValueChange={handleFactorChange}
            >
              <SelectTrigger id="mfa-factor" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {verifiedFactors.map((factor) => (
                  <SelectItem key={factor.id} value={factor.id}>
                    {factor.friendlyName || t("auth.mfa.defaultFactorName")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("auth.mfa.factorLabel")}:{" "}
            <span className="font-medium text-foreground">
              {activeFactor.friendlyName || t("auth.mfa.defaultFactorName")}
            </span>
          </p>
        )}

        {!challengeId && !challenging ? (
          <InlineAlert
            variant="info"
            description={t("auth.mfa.challengePrompt")}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void requestChallenge(activeFactor.id)}
              >
                <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                <span>{t("auth.mfa.refreshChallenge")}</span>
              </Button>
            }
          />
        ) : null}

        <FormField
          label={t("auth.mfa.codeLabel")}
          htmlFor="mfa-totp-code"
          hint={t("auth.mfa.codeHint")}
          error={codeError}
          required
          requirementHint="none"
        >
          <TextInput
            ref={codeRef}
            id="mfa-totp-code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder={t("auth.mfa.codePlaceholder")}
            className="font-mono tracking-[0.3em] text-base"
            value={code}
            onChange={(event) => {
              const digitsOnly = event.target.value.replace(/\D/g, "").slice(0, 6)
              setCode(digitsOnly)
              if (codeError) {
                setCodeError(validateCodeField(digitsOnly))
              }
            }}
            onBlur={() => {
              if (code.length > 0) {
                setCodeError(validateCodeField(code))
              }
            }}
          />
        </FormField>

        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={verifying || challenging}
            className="w-full"
          >
            {t("auth.mfa.submitVerify")}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={challenging}
            disabled={verifying}
            onClick={() => void requestChallenge(activeFactor.id)}
          >
            <RefreshCwIcon aria-hidden="true" className="size-3.5" />
            <span>{t("auth.mfa.refreshChallenge")}</span>
          </Button>
        </div>
      </form>
    </AuthCard>
  )
}
