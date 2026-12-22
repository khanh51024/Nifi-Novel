"use client"

import "@/components/i18n/register-mod"

import * as React from "react"
import Link from "next/link"
import { cn } from "cn"
import {
  BookOpenIcon,
  ExternalLinkIcon,
  Link2Icon,
  MailIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserIcon,
  XCircleIcon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { ModApiError } from "@/features/moderation/mod-api"
import { formatModDateTime } from "@/features/moderation/mod-format"
import {
  ModNovelPicker,
  type ModPickedNovel,
} from "@/features/moderation/mod-novel-picker"
import type { ModTakedown } from "@/lib/contracts/takedown"
import { takedownDecisionSchemaFor } from "@/lib/schemas/takedown"

const MAX_NOTE_LENGTH = 1000

const TAKEDOWN_STATUS_STYLE: Record<ModTakedown["status"], string> = {
  open: "border-warning-border bg-warning-bg text-warning-text",
  resolved: "border-destructive-border bg-destructive-bg text-destructive-text",
  dismissed: "border-border bg-muted text-muted-foreground",
}

function getTakedownStatusLabel(status: ModTakedown["status"]): string {
  if (status === "open") return t("mod.takedown.statusOpen")
  if (status === "resolved") return t("mod.takedown.statusResolved")
  return t("mod.takedown.statusDismissed")
}

function parseSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href
    }
    return null
  } catch {
    return null
  }
}

export interface ModTakedownDecisionPayload {
  item: ModTakedown
  remove: boolean
  note: string
  novelId: string | null
}

export interface ModTakedownCardProps {
  item: ModTakedown
  isBusy?: boolean
  actionError?: ModApiError | Error | null
  onClearError?: () => void
  onDecide: (payload: ModTakedownDecisionPayload) => void
}

export function ModTakedownCard({
  item,
  isBusy = false,
  actionError = null,
  onClearError,
  onDecide,
}: ModTakedownCardProps) {
  const pickerInputId = React.useId()
  const noteInputId = React.useId()

  const [note, setNote] = React.useState("")
  const [noteError, setNoteError] = React.useState<string | null>(null)
  const [novelError, setNovelError] = React.useState<string | null>(null)
  const [isChangingNovel, setIsChangingNovel] = React.useState(false)
  const [pickedNovel, setPickedNovel] = React.useState<ModPickedNovel | null>(
    null
  )
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  const safeHref = React.useMemo(() => parseSafeHttpUrl(item.url), [item.url])
  const trimmedNote = note.trim()
  const noteCharCount = [...trimmedNote].length
  const isMfaError =
    actionError instanceof ModApiError && actionError.isMfaRequired

  const effectiveNovel: ModPickedNovel | null = item.novel
    ? isChangingNovel
      ? pickedNovel
      : item.novel
    : pickedNovel

  const computeRemovalNovelId = (): string | null => {
    if (item.novel) {
      if (!isChangingNovel) return null
      if (!pickedNovel || pickedNovel.id === item.novel.id) return null
      return pickedNovel.id
    }
    return pickedNovel?.id ?? null
  }

  const validateNote = (): string | null => {
    if (noteCharCount === 0) {
      return t("mod.takedown.noteRequiredError")
    }
    if (noteCharCount > MAX_NOTE_LENGTH) {
      return t("mod.takedown.noteTooLongError")
    }
    return null
  }

  const focusFieldById = (id: string) => {
    const element = document.getElementById(id)
    if (element instanceof HTMLElement) {
      element.focus()
    }
  }

  const handleDismissClick = () => {
    if (isBusy) return
    onClearError?.()
    setNovelError(null)

    const nextNoteError = validateNote()
    if (nextNoteError) {
      setNoteError(nextNoteError)
      focusFieldById(noteInputId)
      return
    }

    const parsed = takedownDecisionSchemaFor(item.novel?.id ?? null).safeParse({
      remove: false,
      note: trimmedNote,
      novelId: null,
    })

    if (!parsed.success) {
      setNoteError(t("mod.takedown.noteRequiredError"))
      focusFieldById(noteInputId)
      return
    }

    setNoteError(null)
    onDecide({
      item,
      remove: false,
      note: parsed.data.note,
      novelId: null,
    })
  }

  const handleRemoveClick = () => {
    if (isBusy) return
    onClearError?.()

    const nextNoteError = validateNote()
    const novelIdToSend = computeRemovalNovelId()
    const hasResolvedNovel = effectiveNovel !== null
    const nextNovelError = hasResolvedNovel
      ? null
      : t("mod.takedown.novelRequiredError")

    setNovelError(nextNovelError)
    setNoteError(nextNoteError)

    if (nextNovelError) {
      focusFieldById(pickerInputId)
      return
    }
    if (nextNoteError) {
      focusFieldById(noteInputId)
      return
    }

    const parsed = takedownDecisionSchemaFor(item.novel?.id ?? null).safeParse({
      remove: true,
      note: trimmedNote,
      novelId: novelIdToSend,
    })

    if (!parsed.success) {
      const hasNovelIssue = parsed.error.issues.some((issue) =>
        issue.path.includes("novelId")
      )
      if (hasNovelIssue) {
        setNovelError(t("mod.takedown.novelRequiredError"))
        focusFieldById(pickerInputId)
      } else {
        setNoteError(t("mod.takedown.noteRequiredError"))
        focusFieldById(noteInputId)
      }
      return
    }

    setConfirmOpen(true)
  }

  const handleConfirmRemove = () => {
    if (isBusy || !effectiveNovel) return
    const novelIdToSend = computeRemovalNovelId()
    const parsed = takedownDecisionSchemaFor(item.novel?.id ?? null).safeParse({
      remove: true,
      note: trimmedNote,
      novelId: novelIdToSend,
    })
    if (!parsed.success) return

    setConfirmOpen(false)
    onDecide({
      item,
      remove: true,
      note: parsed.data.note,
      novelId: parsed.data.novelId,
    })
  }

  return (
    <article data-testid={`mod-takedown-item-${item.id}`}>
      <Card className="overflow-hidden">
        <CardHeader className="space-y-2 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge
              variant="outline"
              className={cn(
                "h-6 px-2.5 text-xs font-medium",
                TAKEDOWN_STATUS_STYLE[item.status]
              )}
            >
              {getTakedownStatusLabel(item.status)}
            </Badge>

            <time
              dateTime={item.createdAt}
              className="text-xs text-muted-foreground"
            >
              {t("mod.takedown.createdAt", {
                time: formatModDateTime(item.createdAt),
              })}
            </time>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-border/80 bg-muted/25 p-3.5 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <UserIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t("mod.takedown.claimantLabel")}</span>
              </p>
              <p className="break-words text-sm font-semibold text-foreground">
                {item.name}
              </p>
            </div>

            <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <MailIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t("mod.takedown.emailLabel")}</span>
              </p>
              <p className="break-all font-mono text-xs text-foreground">
                {item.email}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-lg border border-border/70 bg-background p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Link2Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{t("mod.takedown.urlLabel")}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 break-all font-mono text-xs text-foreground">
                {item.url}
              </p>
              {safeHref ? (
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  aria-label={t("mod.takedown.openUrlAria")}
                  className="inline-flex min-h-7 shrink-0 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  <span>{t("mod.takedown.openUrlAria")}</span>
                  <ExternalLinkIcon aria-hidden="true" className="size-3" />
                </a>
              ) : (
                <span className="text-xs italic text-muted-foreground">
                  {t("mod.takedown.invalidUrlNote")}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1 rounded-lg border border-border/70 bg-background p-3">
            <p className="text-xs font-medium text-muted-foreground">
              {t("mod.takedown.descriptionLabel")}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
              {item.description}
            </p>
          </div>

          <div className="space-y-2.5 rounded-lg border border-border/80 bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <BookOpenIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span>{t("mod.takedown.novelLabel")}</span>
              </p>

              {item.status === "open" && item.novel ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBusy}
                  className="h-8 px-2 text-xs"
                  onClick={() => {
                    setNovelError(null)
                    if (isChangingNovel) {
                      setIsChangingNovel(false)
                      setPickedNovel(null)
                    } else {
                      setIsChangingNovel(true)
                    }
                  }}
                >
                  {isChangingNovel
                    ? t("mod.takedown.cancelChangeNovelButton")
                    : t("mod.takedown.changeNovelButton")}
                </Button>
              ) : null}
            </div>

            {item.novel && !isChangingNovel ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="break-words font-medium text-foreground">
                  {item.novel.title}
                </span>
                <Link
                  href={`/truyen/${item.novel.slug}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  <span>{t("mod.takedown.openNovelLink")}</span>
                  <ExternalLinkIcon aria-hidden="true" className="size-3" />
                </Link>
              </div>
            ) : item.status === "open" ? (
              <div className="space-y-2">
                {!item.novel ? (
                  <p className="text-xs text-muted-foreground">
                    {t("mod.takedown.novelUnlinked")}
                  </p>
                ) : null}
                <ModNovelPicker
                  inputId={pickerInputId}
                  selectedNovel={pickedNovel}
                  disabled={isBusy}
                  error={novelError ?? undefined}
                  onSelect={(novel) => {
                    setPickedNovel(novel)
                    if (novelError) setNovelError(null)
                  }}
                />
              </div>
            ) : (
              <p className="text-xs italic text-muted-foreground">
                {t("mod.takedown.novelUnlinked")}
              </p>
            )}
          </div>

          {item.handledAt ? (
            <div className="space-y-1 rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <ShieldCheckIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <span>
                  {item.handledBy
                    ? t("mod.takedown.handledSummary", {
                        actor: item.handledBy.displayName,
                        time: formatModDateTime(item.handledAt),
                      })
                    : t("mod.takedown.handledSummaryUnknown", {
                        time: formatModDateTime(item.handledAt),
                      })}
                </span>
              </p>
              {item.note ? (
                <p className="whitespace-pre-wrap break-words">
                  {t("mod.takedown.handledNote", { note: item.note })}
                </p>
              ) : null}
            </div>
          ) : null}

          {item.status === "open" ? (
            <div className="space-y-3 border-t border-border/70 pt-3">
              <FormField
                label={t("mod.takedown.noteLabel")}
                htmlFor={noteInputId}
                required
                hint={t("mod.takedown.noteHint")}
                error={noteError ?? undefined}
                counter={{ current: noteCharCount, max: MAX_NOTE_LENGTH }}
              >
                <Textarea
                  id={noteInputId}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value)
                    if (noteError) setNoteError(null)
                    if (actionError) onClearError?.()
                  }}
                  placeholder={t("mod.takedown.notePlaceholder")}
                  rows={3}
                  disabled={isBusy}
                  className="min-h-20 bg-background"
                />
              </FormField>

              {actionError ? (
                <InlineAlert
                  variant={isMfaError ? "warning" : "error"}
                  description={actionError.message}
                  action={
                    isMfaError ? (
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href="/xac-minh-mfa?next=%2Fmod%2Fban-quyen"
                          prefetch={false}
                        >
                          <ShieldAlertIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{t("mod.layout.mfaCta")}</span>
                        </Link>
                      </Button>
                    ) : undefined
                  }
                />
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  className="min-h-9"
                  onClick={handleDismissClick}
                >
                  <XCircleIcon aria-hidden="true" className="size-4" />
                  <span>{t("mod.takedown.dismissButton")}</span>
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isBusy}
                  className="min-h-9"
                  onClick={handleRemoveClick}
                >
                  <Trash2Icon aria-hidden="true" className="size-4" />
                  <span>{t("mod.takedown.removeButton")}</span>
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("mod.takedown.confirmRemoveTitle", {
          title: effectiveNovel?.title ?? "",
        })}
        description={t("mod.takedown.confirmRemoveDesc", {
          title: effectiveNovel?.title ?? "",
        })}
        confirmLabel={t("mod.takedown.confirmRemoveButton")}
        destructive
        loading={isBusy}
        onConfirm={handleConfirmRemove}
      />
    </article>
  )
}
