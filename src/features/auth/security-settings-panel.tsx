"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  CheckIcon,
  CopyIcon,
  LogOutIcon,
  QrCodeIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import {
  authRequest,
  type AuthProblem,
  getSafeNextPath,
  mapAccountZodErrors,
  redirectToSignIn,
} from "@/features/auth/api"
import { AuthProblemAlert } from "@/features/auth/auth-problem-alert"
import { AuthCardSkeleton } from "@/features/auth/auth-skeleton"
import { clearPrivateVariantPreference } from "@/features/reader/private-variant-preference"
import {
  type AccountActionResponse,
  accountEndpoints,
  accountPaths,
  type MeResponse,
  type MfaChallengeResponse,
  type MfaEnrollResponse,
  type MfaStatusResponse,
  type MfaVerifyResponse,
} from "@/lib/contracts/account"
import { mfaVerifySchema } from "@/lib/schemas/account"

export function SecuritySettingsPanel() {
  const searchParams = useSearchParams()
  const rawNext = searchParams.get("next")
  const hasExplicitNext = Boolean(rawNext && getSafeNextPath(rawNext, "") !== "")
  const safeNext = getSafeNextPath(rawNext, "/")

  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<AuthProblem | null>(null)
  const [meData, setMeData] = React.useState<MeResponse | null>(null)
  const [mfaData, setMfaData] = React.useState<MfaStatusResponse | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)

  const [enrollData, setEnrollData] = React.useState<MfaEnrollResponse | null>(
    null
  )
  const [enrolling, setEnrolling] = React.useState(false)
  const [copiedSecret, setCopiedSecret] = React.useState(false)

  const [code, setCode] = React.useState("")
  const [codeError, setCodeError] = React.useState<string | undefined>()
  const [verifying, setVerifying] = React.useState(false)
  const [actionProblem, setActionProblem] = React.useState<AuthProblem | null>(
    null
  )

  const [signingOut, setSigningOut] = React.useState(false)
  const [signingOutAll, setSigningOutAll] = React.useState(false)

  const codeRef = React.useRef<HTMLInputElement>(null)
  const alertRef = React.useRef<HTMLDivElement>(null)

  const handleRetryLoad = () => {
    setLoading(true)
    setLoadError(null)
    setReloadKey((prev) => prev + 1)
  }

  React.useEffect(() => {
    let cancelled = false

    async function load() {
      const [meRes, mfaRes] = await Promise.all([
        authRequest<MeResponse>(accountEndpoints.me, { method: "GET" }),
        authRequest<MfaStatusResponse>(accountEndpoints.mfaStatus, {
          method: "GET",
        }),
      ])
      if (cancelled) return

      if (
        (!meRes.ok && meRes.problem.code === "UNAUTHENTICATED") ||
        (!mfaRes.ok && mfaRes.problem.code === "UNAUTHENTICATED")
      ) {
        redirectToSignIn()
        return
      }

      if (!meRes.ok) {
        setLoading(false)
        setLoadError(meRes.problem)
        return
      }

      if (!mfaRes.ok) {
        setLoading(false)
        setLoadError(mfaRes.problem)
        return
      }

      setMeData(meRes.data)
      setMfaData(mfaRes.data)
      setLoadError(null)
      setLoading(false)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const handleStartEnroll = async () => {
    if (enrolling) return
    setActionProblem(null)
    setEnrolling(true)

    const result = await authRequest<MfaEnrollResponse>(
      accountEndpoints.mfaEnroll,
      { method: "POST" }
    )
    setEnrolling(false)

    if (!result.ok) {
      if (result.problem.code === "UNAUTHENTICATED") {
        redirectToSignIn()
        return
      }
      setActionProblem(result.problem)
      requestAnimationFrame(() => alertRef.current?.focus())
      return
    }

    setEnrollData(result.data)
    setCode("")
    setCodeError(undefined)
    requestAnimationFrame(() => codeRef.current?.focus())
  }

  const handleCopySecret = async () => {
    if (!enrollData?.secret) return
    try {
      await navigator.clipboard.writeText(enrollData.secret)
      setCopiedSecret(true)
      notify.success(t("auth.security.secretCopied"))
      setTimeout(() => setCopiedSecret(false), 2000)
    } catch {
      notify.warning(t("auth.security.secretCopyFailed"))
    }
  }

  const validateTotpCode = (nextCode: string): string | undefined => {
    const trimmed = nextCode.trim()
    if (!trimmed) return t("auth.validation.totpCodeRequired")
    if (!/^\d{6}$/.test(trimmed)) return t("auth.validation.totpCodeInvalid")
    return undefined
  }

  const handleActivateTotp = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault()
    if (!enrollData || verifying) return

    setActionProblem(null)
    const trimmedCode = code.trim()
    const errorMsg = validateTotpCode(trimmedCode)
    if (errorMsg) {
      setCodeError(errorMsg)
      codeRef.current?.focus()
      return
    }

    setVerifying(true)

    const challengeRes = await authRequest<MfaChallengeResponse>(
      accountEndpoints.mfaChallenge,
      {
        method: "POST",
        body: { factorId: enrollData.factorId },
      }
    )

    if (!challengeRes.ok) {
      setVerifying(false)
      if (challengeRes.problem.code === "UNAUTHENTICATED") {
        redirectToSignIn()
        return
      }
      setActionProblem(challengeRes.problem)
      requestAnimationFrame(() => alertRef.current?.focus())
      return
    }

    const parsed = mfaVerifySchema.safeParse({
      factorId: enrollData.factorId,
      challengeId: challengeRes.data.challengeId,
      code: trimmedCode,
    })

    if (!parsed.success) {
      setVerifying(false)
      const mapped = mapAccountZodErrors(parsed.error.issues, {
        code: trimmedCode,
      })
      setCodeError(mapped.code ?? t("auth.validation.totpCodeInvalid"))
      codeRef.current?.focus()
      return
    }

    const verifyRes = await authRequest<MfaVerifyResponse>(
      accountEndpoints.mfaVerify,
      {
        method: "POST",
        body: parsed.data,
      }
    )

    if (!verifyRes.ok) {
      setVerifying(false)
      if (verifyRes.problem.code === "UNAUTHENTICATED") {
        redirectToSignIn()
        return
      }
      setActionProblem(verifyRes.problem)
      requestAnimationFrame(() => alertRef.current?.focus())
      return
    }

    notify.success(t("auth.security.enrollSuccess"))
    window.location.assign(hasExplicitNext ? safeNext : "/me/bao-mat")
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setActionProblem(null)
    setSigningOut(true)

    const result = await authRequest<AccountActionResponse>(
      accountEndpoints.signOut,
      { method: "POST" }
    )
    if (!result.ok) {
      setSigningOut(false)
      if (result.problem.code === "UNAUTHENTICATED") {
        window.location.assign(accountPaths.signIn)
        return
      }
      setActionProblem(result.problem)
      requestAnimationFrame(() => alertRef.current?.focus())
      return
    }

    clearPrivateVariantPreference()
    notify.success(t("auth.security.signOutSuccess"))
    window.location.assign(accountPaths.signIn)
  }

  const handleSignOutAll = async () => {
    if (signingOutAll) return
    setActionProblem(null)
    setSigningOutAll(true)

    const result = await authRequest<AccountActionResponse>(
      accountEndpoints.signOutAll,
      { method: "POST" }
    )
    if (!result.ok) {
      setSigningOutAll(false)
      if (result.problem.code === "UNAUTHENTICATED") {
        window.location.assign(accountPaths.signIn)
        return
      }
      setActionProblem(result.problem)
      requestAnimationFrame(() => alertRef.current?.focus())
      return
    }

    clearPrivateVariantPreference()
    notify.success(t("auth.security.signOutAllSuccess"))
    window.location.assign(accountPaths.signIn)
  }

  if (loading) {
    return (
      <LoadingState
        stage="spinner"
        label={t("auth.security.loading")}
        skeleton={<AuthCardSkeleton />}
      />
    )
  }

  if (loadError) {
    return (
      <ErrorState
        code={loadError.code}
        requestId={loadError.requestId}
        retryAfter={loadError.retryAfter}
        onRetry={handleRetryLoad}
      />
    )
  }

  const verifiedFactors = (mfaData?.factors ?? []).filter(
    (factor) => factor.status === "verified"
  )
  const needsExistingMfaFirst =
    mfaData?.aal !== "aal2" && verifiedFactors.length > 0

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
          {t("auth.security.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("auth.security.description")}
        </p>
      </div>

      {actionProblem ? (
        <AuthProblemAlert problem={actionProblem} alertRef={alertRef} />
      ) : null}

      {hasExplicitNext && mfaData?.aal === "aal2" ? (
        <InlineAlert
          variant="success"
          title={t("auth.security.mfaCompletedNoticeTitle")}
          description={t("auth.security.mfaCompletedNoticeDesc")}
          action={
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => window.location.assign(safeNext)}
            >
              {t("auth.mfa.continueAction")}
            </Button>
          }
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("auth.security.statusSectionTitle")}</CardTitle>
          {meData ? (
            <CardDescription>
              {meData.profile.displayName} (@{meData.profile.username})
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          {mfaData?.aal === "aal2" ? (
            <Badge variant="default" className="gap-1.5">
              <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
              <span>{t("auth.security.aal2Badge")}</span>
            </Badge>
          ) : (
            <Badge variant="secondary" className="gap-1.5">
              <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
              <span>{t("auth.security.aal1Badge")}</span>
            </Badge>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("auth.security.totpSectionTitle")}</CardTitle>
          <CardDescription>{t("auth.security.totpSectionDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {mfaData && mfaData.factors.length > 0 ? (
            <ul className="space-y-2">
              {mfaData.factors.map((factor) => (
                <li
                  key={factor.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm"
                >
                  <span className="font-medium text-foreground">
                    {factor.friendlyName || t("auth.mfa.defaultFactorName")}
                  </span>
                  <Badge
                    variant={
                      factor.status === "verified" ? "default" : "outline"
                    }
                  >
                    {factor.status === "verified"
                      ? t("auth.security.factorVerified")
                      : t("auth.security.factorUnverified")}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}

          {needsExistingMfaFirst ? (
            <InlineAlert
              variant="info"
              description={t("auth.security.requireAal2ToEnroll")}
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href="/xac-minh-mfa?next=%2Fme%2Fbao-mat">
                    {t("auth.security.verifyNowAction")}
                  </Link>
                </Button>
              }
            />
          ) : !enrollData ? (
            <Button
              type="button"
              variant="primary"
              loading={enrolling}
              onClick={() => void handleStartEnroll()}
            >
              <QrCodeIcon aria-hidden="true" className="size-4" />
              <span>{t("auth.security.startEnrollButton")}</span>
            </Button>
          ) : (
            <div className="space-y-5 rounded-xl border border-border bg-muted/20 p-4">
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {t("auth.security.qrStepTitle")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t("auth.security.qrStepDesc")}
                </p>

                <div className="flex flex-col items-start gap-4 pt-2 sm:flex-row sm:items-center">
                  <div className="inline-flex rounded-lg border border-border bg-white p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={enrollData.qrCode}
                      alt={t("auth.security.qrAlt")}
                      width={192}
                      height={192}
                      className="size-44 object-contain"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("auth.security.secretLabel")}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs break-all select-all">
                        {enrollData.secret}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopySecret()}
                      >
                        {copiedSecret ? (
                          <CheckIcon aria-hidden="true" className="size-3.5" />
                        ) : (
                          <CopyIcon aria-hidden="true" className="size-3.5" />
                        )}
                        <span>{t("auth.security.copySecret")}</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              <Separator />

              <form
                onSubmit={handleActivateTotp}
                noValidate
                className="space-y-4"
              >
                <h2 className="text-sm font-semibold text-foreground">
                  {t("auth.security.verifyStepTitle")}
                </h2>

                <FormField
                  label={t("auth.mfa.codeLabel")}
                  htmlFor="enroll-totp-code"
                  hint={t("auth.mfa.codeHint")}
                  error={codeError}
                  required
                  requirementHint="none"
                >
                  <TextInput
                    ref={codeRef}
                    id="enroll-totp-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder={t("auth.mfa.codePlaceholder")}
                    className="max-w-48 font-mono text-base tracking-[0.3em]"
                    value={code}
                    onChange={(event) => {
                      const digitsOnly = event.target.value
                        .replace(/\D/g, "")
                        .slice(0, 6)
                      setCode(digitsOnly)
                      if (codeError) {
                        setCodeError(validateTotpCode(digitsOnly))
                      }
                    }}
                    onBlur={() => {
                      if (code.length > 0) {
                        setCodeError(validateTotpCode(code))
                      }
                    }}
                  />
                </FormField>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" variant="primary" loading={verifying}>
                    {t("auth.security.activateButton")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={verifying}
                    onClick={() => {
                      setEnrollData(null)
                      setCode("")
                      setCodeError(undefined)
                    }}
                  >
                    {t("auth.security.cancelEnrollButton")}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("auth.security.sessionsSectionTitle")}</CardTitle>
          <CardDescription>
            {t("auth.security.sessionsSectionDesc")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            loading={signingOut}
            disabled={signingOutAll}
            onClick={() => void handleSignOut()}
          >
            <LogOutIcon aria-hidden="true" className="size-4" />
            <span>{t("auth.security.signOutButton")}</span>
          </Button>

          <ConfirmDialog
            destructive
            title={t("auth.security.signOutAllConfirmTitle")}
            description={t("auth.security.signOutAllConfirmDesc")}
            confirmLabel={t("auth.security.signOutAllButton")}
            loading={signingOutAll}
            onConfirm={handleSignOutAll}
            trigger={
              <Button
                type="button"
                variant="destructive"
                disabled={signingOut || signingOutAll}
              >
                {t("auth.security.signOutAllButton")}
              </Button>
            }
          />
        </CardContent>
      </Card>
    </div>
  )
}
