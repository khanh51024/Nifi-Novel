"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  XIcon,
} from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { IconButton } from "@/components/common/icon-button"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { TextInput, Textarea } from "@/components/common/text-input"
import { formatDate, formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ADMIN_CONFIG_QUERY_KEYS,
  updateAdminConfig,
} from "@/features/admin/config/admin-config-api"
import { AdminApiError } from "@/features/admin/shared/admin-api"
import { AdminMfaState } from "@/features/admin/shared/admin-guard"
import { AdminListSkeleton } from "@/features/admin/shared/admin-skeletons"
import type { AdminConfig, AdminConfigEntry } from "@/lib/contracts/admin"
import {
  CONFIG_VALUE_SCHEMAS,
  type ConfigUpdateInput,
} from "@/lib/schemas/admin"

type KnownConfigKey = keyof typeof CONFIG_VALUE_SCHEMAS
type ProviderId = "gemini" | "openrouter" | "grok"

const ALL_PROVIDERS: readonly ProviderId[] = ["gemini", "openrouter", "grok"]

const PROVIDER_KEYS = new Set<string>([
  "ai.providers.translate",
  "ai.providers.moderate",
  "ai.providers.extract",
])

const MODELS_KEYS = new Set<string>([
  "ai.models.gemini",
  "ai.models.openrouter",
  "ai.models.grok",
])

const LIMITS_KEYS = new Set<string>([
  "ai.limits.gemini",
  "ai.limits.openrouter",
  "ai.limits.grok",
])

const FEATURE_KEYS = new Set<string>(["feature.maintenance", "feature.giphy"])

interface ConfigGroupSpec {
  id: string
  titleKey: string
  descKey: string
  keys: readonly string[]
}

const CONFIG_GROUPS: readonly ConfigGroupSpec[] = [
  {
    id: "quotas",
    titleKey: "admin.config.ai.groups.quotas",
    descKey: "admin.config.ai.groups.quotasDesc",
    keys: [
      "quota.translate_chars.reader",
      "quota.translate_chars.author",
      "quota.translate_chars.moderator",
      "quota.translate_chars.admin",
      "ai.daily_budget_chars",
      "ai.moderation_reserve_pct",
    ],
  },
  {
    id: "providers",
    titleKey: "admin.config.ai.groups.providers",
    descKey: "admin.config.ai.groups.providersDesc",
    keys: [
      "ai.providers.translate",
      "ai.providers.moderate",
      "ai.providers.extract",
    ],
  },
  {
    id: "models",
    titleKey: "admin.config.ai.groups.models",
    descKey: "admin.config.ai.groups.modelsDesc",
    keys: ["ai.models.gemini", "ai.models.openrouter", "ai.models.grok"],
  },
  {
    id: "limits",
    titleKey: "admin.config.ai.groups.limits",
    descKey: "admin.config.ai.groups.limitsDesc",
    keys: [
      "ai.limits.gemini",
      "ai.limits.openrouter",
      "ai.limits.grok",
      "ai.timeouts",
      "ai.chars_per_token",
      "ai.breaker_failures",
      "ai.translate_lease_seconds",
    ],
  },
  {
    id: "ratesRankMod",
    titleKey: "admin.config.ai.groups.ratesRankMod",
    descKey: "admin.config.ai.groups.ratesRankModDesc",
    keys: [
      "rate.comment_per_minute",
      "rate.comment_per_day",
      "rate.submit_per_hour.reader",
      "rate.submit_per_hour.author",
      "rate.retranslate_per_day",
      "rate.explain_per_minute",
      "rank.trend_half_life_days",
      "rank.trend_favorite_weight",
      "rank.rating_prior_votes",
      "rank.rating_min_votes",
      "rank.similar_top_k",
      "rank.coread_min_support",
      "rank.coread_max_items_per_user",
      "rank.genre_pool_size",
      "moderation.report_threshold",
      "moderation.auto_approve_trust",
    ],
  },
]

function isKnownConfigKey(key: string): key is KnownConfigKey {
  return key in CONFIG_VALUE_SCHEMAS
}

function getKeyLabel(key: string): string {
  const translated = t(`admin.config.ai.keys.${key}`)
  return translated === `admin.config.ai.keys.${key}` ? key : translated
}

function formatUpdatedAt(iso: string): string {
  return formatDate(iso, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  })
}

function formatBytesHuman(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) {
    return `${formatNumber(mb / 1024, { maximumFractionDigits: 2 })} GB (${formatNumber(bytes)} bytes)`
  }
  return `${formatNumber(mb, { maximumFractionDigits: 1 })} MB (${formatNumber(bytes)} bytes)`
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function parseLinesToModelIds(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

function modelArrayToLines(value: unknown): string {
  if (!Array.isArray(value)) return ""
  return value.filter((item): item is string => typeof item === "string").join("\n")
}

interface ConfigKeyCardProps {
  entry: AdminConfigEntry
  onSaved: (updated: AdminConfigEntry) => void
}

function ConfigKeyCard({ entry, onSaved }: ConfigKeyCardProps) {
  const knownKey = isKnownConfigKey(entry.key) ? entry.key : null
  const label = getKeyLabel(entry.key)

  const [numberDraft, setNumberDraft] = React.useState(() =>
    typeof entry.value === "number" ? String(entry.value) : ""
  )
  const [providersDraft, setProvidersDraft] = React.useState<ProviderId[]>(() =>
    Array.isArray(entry.value)
      ? entry.value.filter((item): item is ProviderId =>
          ALL_PROVIDERS.includes(item as ProviderId)
        )
      : []
  )
  const [modelsDraft, setModelsDraft] = React.useState(() => {
    const rec = asRecord(entry.value)
    return {
      translate: modelArrayToLines(rec.translate),
      moderate: modelArrayToLines(rec.moderate),
      extract: modelArrayToLines(rec.extract),
    }
  })
  const [limitsDraft, setLimitsDraft] = React.useState(() => {
    const rec = asRecord(entry.value)
    return {
      rpm: typeof rec.rpm === "number" ? String(rec.rpm) : "0",
      tpm: typeof rec.tpm === "number" ? String(rec.tpm) : "0",
      rpd: typeof rec.rpd === "number" ? String(rec.rpd) : "0",
    }
  })
  const [timeoutsDraft, setTimeoutsDraft] = React.useState(() => {
    const rec = asRecord(entry.value)
    return {
      firstTokenMs:
        typeof rec.firstTokenMs === "number" ? String(rec.firstTokenMs) : "0",
      chunkMs: typeof rec.chunkMs === "number" ? String(rec.chunkMs) : "0",
    }
  })
  const [charsDraft, setCharsDraft] = React.useState(() => {
    const rec = asRecord(entry.value)
    return {
      en: typeof rec.en === "number" ? String(rec.en) : "4",
      zh: typeof rec.zh === "number" ? String(rec.zh) : "1.5",
      vi: typeof rec.vi === "number" ? String(rec.vi) : "3",
    }
  })

  const [fieldError, setFieldError] = React.useState<string | null>(null)

  const syncFromEntry = React.useCallback((source: AdminConfigEntry) => {
    setFieldError(null)
    if (typeof source.value === "number") {
      setNumberDraft(String(source.value))
    }
    if (PROVIDER_KEYS.has(source.key) && Array.isArray(source.value)) {
      setProvidersDraft(
        source.value.filter((item): item is ProviderId =>
          ALL_PROVIDERS.includes(item as ProviderId)
        )
      )
    }
    if (MODELS_KEYS.has(source.key)) {
      const rec = asRecord(source.value)
      setModelsDraft({
        translate: modelArrayToLines(rec.translate),
        moderate: modelArrayToLines(rec.moderate),
        extract: modelArrayToLines(rec.extract),
      })
    }
    if (LIMITS_KEYS.has(source.key)) {
      const rec = asRecord(source.value)
      setLimitsDraft({
        rpm: typeof rec.rpm === "number" ? String(rec.rpm) : "0",
        tpm: typeof rec.tpm === "number" ? String(rec.tpm) : "0",
        rpd: typeof rec.rpd === "number" ? String(rec.rpd) : "0",
      })
    }
    if (source.key === "ai.timeouts") {
      const rec = asRecord(source.value)
      setTimeoutsDraft({
        firstTokenMs:
          typeof rec.firstTokenMs === "number" ? String(rec.firstTokenMs) : "0",
        chunkMs: typeof rec.chunkMs === "number" ? String(rec.chunkMs) : "0",
      })
    }
    if (source.key === "ai.chars_per_token") {
      const rec = asRecord(source.value)
      setCharsDraft({
        en: typeof rec.en === "number" ? String(rec.en) : "4",
        zh: typeof rec.zh === "number" ? String(rec.zh) : "1.5",
        vi: typeof rec.vi === "number" ? String(rec.vi) : "3",
      })
    }
  }, [])

  const buildCandidateValue = React.useCallback((): {
    ok: true
    value: ConfigUpdateInput["value"]
  } | {
    ok: false
    error: string
  } => {
    if (PROVIDER_KEYS.has(entry.key)) {
      if (providersDraft.length === 0) {
        return { ok: false, error: t("admin.config.ai.providerControls.minOneError") }
      }
      return { ok: true, value: [...providersDraft] }
    }

    if (MODELS_KEYS.has(entry.key)) {
      return {
        ok: true,
        value: {
          translate: parseLinesToModelIds(modelsDraft.translate),
          moderate: parseLinesToModelIds(modelsDraft.moderate),
          extract: parseLinesToModelIds(modelsDraft.extract),
        },
      }
    }

    if (LIMITS_KEYS.has(entry.key)) {
      const rpm = Number(limitsDraft.rpm)
      const tpm = Number(limitsDraft.tpm)
      const rpd = Number(limitsDraft.rpd)
      if (!Number.isFinite(rpm) || !Number.isFinite(tpm) || !Number.isFinite(rpd)) {
        return { ok: false, error: t("admin.config.ai.validation.invalidNumber") }
      }
      return { ok: true, value: { rpm, tpm, rpd } }
    }

    if (entry.key === "ai.timeouts") {
      const firstTokenMs = Number(timeoutsDraft.firstTokenMs)
      const chunkMs = Number(timeoutsDraft.chunkMs)
      if (!Number.isFinite(firstTokenMs) || !Number.isFinite(chunkMs)) {
        return { ok: false, error: t("admin.config.ai.validation.invalidNumber") }
      }
      return { ok: true, value: { firstTokenMs, chunkMs } }
    }

    if (entry.key === "ai.chars_per_token") {
      const en = Number(charsDraft.en)
      const zh = Number(charsDraft.zh)
      const vi = Number(charsDraft.vi)
      if (!Number.isFinite(en) || !Number.isFinite(zh) || !Number.isFinite(vi)) {
        return { ok: false, error: t("admin.config.ai.validation.invalidNumber") }
      }
      return { ok: true, value: { en, zh, vi } }
    }

    const trimmed = numberDraft.trim()
    if (trimmed.length === 0) {
      return { ok: false, error: t("admin.config.ai.validation.invalidNumber") }
    }
    const parsedNum = Number(trimmed)
    if (!Number.isFinite(parsedNum)) {
      return { ok: false, error: t("admin.config.ai.validation.invalidNumber") }
    }
    return { ok: true, value: parsedNum }
  }, [
    charsDraft.en,
    charsDraft.vi,
    charsDraft.zh,
    entry.key,
    limitsDraft.rpd,
    limitsDraft.rpm,
    limitsDraft.tpm,
    modelsDraft.extract,
    modelsDraft.moderate,
    modelsDraft.translate,
    numberDraft,
    providersDraft,
    timeoutsDraft.chunkMs,
    timeoutsDraft.firstTokenMs,
  ])

  const isDirty = React.useMemo(() => {
    const candidate = buildCandidateValue()
    if (!candidate.ok) return true
    return JSON.stringify(candidate.value) !== JSON.stringify(entry.value)
  }, [buildCandidateValue, entry.value])

  const saveMutation = useMutation({
    mutationFn: (payload: ConfigUpdateInput) => updateAdminConfig(payload),
    onSuccess: (updated) => {
      setFieldError(null)
      onSaved(updated)
      notify.success(t("admin.config.toasts.configSaved", { key: label }))
    },
    onError: (error) => {
      if (error instanceof AdminApiError) {
        const message = error.problem.detail ?? error.message
        setFieldError(message)
        notify.error(message, {
          id: `config-${entry.key}`,
          requestId: error.problem.requestId,
        })
      } else {
        const fallback = t("admin.errors.saveConfig")
        setFieldError(fallback)
        notify.error(fallback)
      }
    },
  })

  if (!knownKey) return null

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saveMutation.isPending) return

    const candidate = buildCandidateValue()
    if (!candidate.ok) {
      setFieldError(candidate.error)
      return
    }

    const schema = CONFIG_VALUE_SCHEMAS[knownKey]
    const parsedValue = schema.safeParse(candidate.value)
    if (!parsedValue.success) {
      setFieldError(t("admin.config.ai.validation.invalidValue"))
      return
    }

    setFieldError(null)
    saveMutation.mutate({
      key: knownKey,
      value: parsedValue.data,
      isPublic: entry.isPublic,
    })
  }

  const moveProvider = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta
    if (nextIndex < 0 || nextIndex >= providersDraft.length) return
    const next = [...providersDraft]
    const [moved] = next.splice(index, 1)
    if (moved) {
      next.splice(nextIndex, 0, moved)
      setProvidersDraft(next)
      setFieldError(null)
    }
  }

  const removeProvider = (provider: ProviderId) => {
    if (providersDraft.length <= 1) {
      setFieldError(t("admin.config.ai.providerControls.minOneError"))
      return
    }
    setProvidersDraft((prev) => prev.filter((item) => item !== provider))
    setFieldError(null)
  }

  const addProvider = (provider: ProviderId) => {
    if (providersDraft.includes(provider)) return
    setProvidersDraft((prev) => [...prev, provider])
    setFieldError(null)
  }

  const availableProviders = ALL_PROVIDERS.filter(
    (provider) => !providersDraft.includes(provider)
  )

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      data-testid={`config-key-${entry.key}`}
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">{label}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
              {entry.key}
            </code>
            <Badge variant="outline" className="h-5 text-[11px]">
              {entry.isPublic
                ? t("admin.config.ai.publicBadge")
                : t("admin.config.ai.privateBadge")}
            </Badge>
            <span>
              {t("admin.config.ai.updatedAt", {
                time: formatUpdatedAt(entry.updatedAt),
              })}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isDirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saveMutation.isPending}
              onClick={() => syncFromEntry(entry)}
              className="min-h-9"
            >
              <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              <span>{t("admin.config.ai.resetKey")}</span>
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={saveMutation.isPending}
            disabled={!isDirty}
            className="min-h-9"
          >
            <SaveIcon aria-hidden="true" className="size-3.5" />
            <span>{t("admin.config.ai.saveKey")}</span>
          </Button>
        </div>
      </div>

      {PROVIDER_KEYS.has(entry.key) ? (
        <div className="space-y-2.5">
          <ol className="space-y-2">
            {providersDraft.map((provider, index) => {
              const providerLabel = t(
                `admin.config.ai.providerLabels.${provider}`
              )
              return (
                <li
                  key={provider}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="h-5 tabular-nums">
                      #{index + 1}
                    </Badge>
                    <span className="text-sm font-medium text-foreground">
                      {providerLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <IconButton
                      icon={<ArrowUpIcon className="size-4" />}
                      label={t("admin.config.ai.providerControls.moveUp", {
                        provider: providerLabel,
                        key: label,
                      })}
                      size="icon-sm"
                      variant="outline"
                      disabled={index === 0 || saveMutation.isPending}
                      onClick={() => moveProvider(index, -1)}
                    />
                    <IconButton
                      icon={<ArrowDownIcon className="size-4" />}
                      label={t("admin.config.ai.providerControls.moveDown", {
                        provider: providerLabel,
                        key: label,
                      })}
                      size="icon-sm"
                      variant="outline"
                      disabled={
                        index === providersDraft.length - 1 ||
                        saveMutation.isPending
                      }
                      onClick={() => moveProvider(index, 1)}
                    />
                    <IconButton
                      icon={<XIcon className="size-4" />}
                      label={t("admin.config.ai.providerControls.remove", {
                        provider: providerLabel,
                        key: label,
                      })}
                      size="icon-sm"
                      variant="ghost"
                      disabled={
                        providersDraft.length <= 1 || saveMutation.isPending
                      }
                      onClick={() => removeProvider(provider)}
                    />
                  </div>
                </li>
              )
            })}
          </ol>

          {availableProviders.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {availableProviders.map((provider) => {
                const providerLabel = t(
                  `admin.config.ai.providerLabels.${provider}`
                )
                return (
                  <Button
                    key={provider}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveMutation.isPending}
                    onClick={() => addProvider(provider)}
                    className="min-h-9"
                  >
                    <PlusIcon aria-hidden="true" className="size-3.5" />
                    <span>
                      {t("admin.config.ai.providerControls.add", {
                        provider: providerLabel,
                      })}
                    </span>
                  </Button>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : MODELS_KEYS.has(entry.key) ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {(["translate", "moderate", "extract"] as const).map((taskKey) => (
            <FormField
              key={taskKey}
              label={t(`admin.config.ai.fields.${taskKey}`)}
              hint={t("admin.config.ai.fields.modelsHint")}
            >
              <Textarea
                autoResize={false}
                rows={3}
                value={modelsDraft[taskKey]}
                onChange={(event) => {
                  setModelsDraft((prev) => ({
                    ...prev,
                    [taskKey]: event.target.value,
                  }))
                  setFieldError(null)
                }}
                disabled={saveMutation.isPending}
                className="font-mono text-xs"
              />
            </FormField>
          ))}
        </div>
      ) : LIMITS_KEYS.has(entry.key) ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {(["rpm", "tpm", "rpd"] as const).map((field) => (
            <FormField key={field} label={t(`admin.config.ai.fields.${field}`)}>
              <TextInput
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={limitsDraft[field]}
                onChange={(event) => {
                  setLimitsDraft((prev) => ({
                    ...prev,
                    [field]: event.target.value,
                  }))
                  setFieldError(null)
                }}
                disabled={saveMutation.isPending}
              />
            </FormField>
          ))}
        </div>
      ) : entry.key === "ai.timeouts" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {(["firstTokenMs", "chunkMs"] as const).map((field) => (
            <FormField key={field} label={t(`admin.config.ai.fields.${field}`)}>
              <TextInput
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={timeoutsDraft[field]}
                onChange={(event) => {
                  setTimeoutsDraft((prev) => ({
                    ...prev,
                    [field]: event.target.value,
                  }))
                  setFieldError(null)
                }}
                disabled={saveMutation.isPending}
              />
            </FormField>
          ))}
        </div>
      ) : entry.key === "ai.chars_per_token" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {(["en", "zh", "vi"] as const).map((field) => (
            <FormField key={field} label={t(`admin.config.ai.fields.${field}`)}>
              <TextInput
                type="number"
                inputMode="decimal"
                min={0.1}
                step="any"
                value={charsDraft[field]}
                onChange={(event) => {
                  setCharsDraft((prev) => ({
                    ...prev,
                    [field]: event.target.value,
                  }))
                  setFieldError(null)
                }}
                disabled={saveMutation.isPending}
              />
            </FormField>
          ))}
        </div>
      ) : (
        <FormField
          label={label}
          error={fieldError ?? undefined}
          className="max-w-sm"
        >
          <TextInput
            type="number"
            inputMode="numeric"
            min={
              entry.key === "moderation.auto_approve_trust"
                ? 0
                : entry.key.includes("lease") ||
                    entry.key.includes("breaker") ||
                    entry.key.includes("half_life") ||
                    entry.key.includes("similar") ||
                    entry.key.includes("coread") ||
                    entry.key.includes("pool") ||
                    entry.key.includes("threshold")
                  ? 1
                  : 0
            }
            max={
              entry.key === "ai.moderation_reserve_pct"
                ? 100
                : entry.key === "moderation.auto_approve_trust"
                  ? 3
                  : undefined
            }
            step={1}
            value={numberDraft}
            onChange={(event) => {
              setNumberDraft(event.target.value)
              setFieldError(null)
            }}
            disabled={saveMutation.isPending}
          />
        </FormField>
      )}

      {fieldError &&
      (PROVIDER_KEYS.has(entry.key) ||
        MODELS_KEYS.has(entry.key) ||
        LIMITS_KEYS.has(entry.key) ||
        entry.key === "ai.timeouts" ||
        entry.key === "ai.chars_per_token") ? (
        <InlineAlert variant="error" description={fieldError} />
      ) : null}
    </form>
  )
}

export interface AiQuotaTabProps {
  data: AdminConfig | undefined
  isLoading: boolean
  isFetching: boolean
  error: unknown
  onRefresh: () => void
}

export function AiQuotaTab({
  data,
  isLoading,
  isFetching,
  error,
  onRefresh,
}: AiQuotaTabProps) {
  const queryClient = useQueryClient()

  const handleSaved = React.useCallback(
    (updated: AdminConfigEntry) => {
      queryClient.setQueryData<AdminConfig>(
        ADMIN_CONFIG_QUERY_KEYS.config,
        (current) => {
          if (!current) return { entries: [updated] }
          return {
            entries: current.entries.map((item) =>
              item.key === updated.key ? updated : item
            ),
          }
        }
      )
      void queryClient.invalidateQueries({
        queryKey: ADMIN_CONFIG_QUERY_KEYS.config,
      })
    },
    [queryClient]
  )

  if (error instanceof AdminApiError && error.isMfaRequired) {
    return <AdminMfaState nextPath="/admin/cau-hinh" />
  }

  if (isLoading) {
    return <AdminListSkeleton count={4} />
  }

  if (error) {
    const problem = error instanceof AdminApiError ? error.problem : undefined
    return (
      <ErrorState
        code={problem?.code ?? "INTERNAL"}
        message={
          error instanceof Error ? error.message : t("admin.errors.loadConfig")
        }
        requestId={problem?.requestId}
        retryAfter={problem?.retryAfter}
        onRetry={onRefresh}
      />
    )
  }

  const entries = (data?.entries ?? []).filter(
    (entry) => !FEATURE_KEYS.has(entry.key)
  )

  if (entries.length === 0) {
    return (
      <EmptyState
        title={t("admin.config.ai.emptyTitle")}
        description={t("admin.config.ai.emptyDesc")}
        action={
          <Button variant="outline" size="sm" onClick={onRefresh}>
            {t("admin.config.refresh")}
          </Button>
        }
      />
    )
  }

  const entryMap = new Map(entries.map((entry) => [entry.key, entry]))
  const dbLimitEntry = entryMap.get("db.limit_bytes")

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InlineAlert
          variant="info"
          description={t("admin.config.ai.introNote")}
          className="flex-1"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={isFetching && !isLoading}
          onClick={onRefresh}
          className="min-h-9 shrink-0"
        >
          <RefreshCwIcon aria-hidden="true" className="size-4" />
          <span>{t("admin.config.refresh")}</span>
        </Button>
      </div>

      {CONFIG_GROUPS.map((group) => {
        const groupEntries = group.keys
          .map((key) => entryMap.get(key))
          .filter((item): item is AdminConfigEntry => item !== undefined)
        if (groupEntries.length === 0) return null

        return (
          <Card key={group.id}>
            <CardHeader>
              <CardTitle>{t(group.titleKey)}</CardTitle>
              <CardDescription>{t(group.descKey)}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {groupEntries.map((entry) => (
                <ConfigKeyCard
                  key={`${entry.key}:${entry.updatedAt}:${JSON.stringify(entry.value)}`}
                  entry={entry}
                  onSaved={handleSaved}
                />
              ))}
            </CardContent>
          </Card>
        )
      })}

      {dbLimitEntry ? (
        <Card data-testid="config-key-db.limit_bytes">
          <CardHeader>
            <CardTitle>{t("admin.config.ai.groups.readOnly")}</CardTitle>
            <CardDescription>
              {t("admin.config.ai.groups.readOnlyDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {getKeyLabel("db.limit_bytes")}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <code className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    db.limit_bytes
                  </code>
                  <Badge variant="secondary" className="h-5 text-[11px]">
                    {t("admin.config.ai.readOnlyBadge")}
                  </Badge>
                  <span>
                    {t("admin.config.ai.updatedAt", {
                      time: formatUpdatedAt(dbLimitEntry.updatedAt),
                    })}
                  </span>
                </div>
              </div>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {typeof dbLimitEntry.value === "number"
                  ? formatBytesHuman(dbLimitEntry.value)
                  : "—"}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
