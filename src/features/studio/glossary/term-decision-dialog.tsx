"use client"

import "@/components/i18n/register-studio"

import * as React from "react"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import type { GlossaryTerm, TermDecisionInput } from "@/lib/contracts/glossary"

export interface TermDecisionDialogProps {
  term: GlossaryTerm | null
  replacedTerm: GlossaryTerm | null
  sourceLang: "en" | "zh" | "vi"
  onOpenChange: (open: boolean) => void
  onDecided: (decision: TermDecisionInput["decision"]) => Promise<void> | void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

export function TermDecisionDialog({
  term,
  replacedTerm,
  sourceLang,
  onOpenChange,
  onDecided,
  returnFocusToRef,
}: TermDecisionDialogProps) {
  return (
    <Dialog open={Boolean(term)} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("studio.glossary.decision.title")}</DialogTitle>
          <DialogDescription>
            {t("studio.glossary.decision.desc")}
          </DialogDescription>
        </DialogHeader>

        {term ? (
          <TermDecisionBody
            key={term.id}
            term={term}
            replacedTerm={replacedTerm}
            sourceLang={sourceLang}
            onClose={() => onOpenChange(false)}
            onDecided={onDecided}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function TermDecisionBody({
  term,
  replacedTerm,
  sourceLang,
  onClose,
  onDecided,
}: {
  term: GlossaryTerm
  replacedTerm: GlossaryTerm | null
  sourceLang: "en" | "zh" | "vi"
  onClose: () => void
  onDecided: (decision: TermDecisionInput["decision"]) => Promise<void> | void
}) {
  const [note, setNote] = React.useState("")
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [pendingAction, setPendingAction] = React.useState<
    "approved" | "rejected" | null
  >(null)

  const trimmedNote = note.trim()
  const noteLength = [...trimmedNote].length
  const noteInvalid = noteLength > 300

  const handleDecision = async (decision: TermDecisionInput["decision"]) => {
    if (pendingAction || noteInvalid) return
    setSubmitError(null)
    setPendingAction(decision)

    try {
      await studioRequest<void>(
        `/api/v1/terms/${encodeURIComponent(term.id)}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(trimmedNote ? { note: trimmedNote } : {}),
          }),
          fallbackError: t("errors.UNKNOWN"),
        }
      )

      notify.success(
        decision === "approved"
          ? t("studio.glossary.decision.approvedToast", {
              source: term.sourceTerm,
            })
          : t("studio.glossary.decision.rejectedToast", {
              source: term.sourceTerm,
            })
      )
      await onDecided(decision)
      onClose()
    } catch (error) {
      if (error instanceof StudioApiError) {
        setSubmitError(error.message)
        notify.fromProblem(error.problem)
      } else {
        setSubmitError(t("errors.UNKNOWN"))
      }
    } finally {
      setPendingAction(null)
    }
  }

  return (
    <>
      <div className="space-y-4">
        <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("studio.glossary.decision.proposedSection")}
            </span>
            <Badge variant="outline">
              {t(`studio.glossary.types.${term.termType}`)}
            </Badge>
          </div>
          <p className="font-medium text-foreground">
            <span lang={sourceLang}>{term.sourceTerm}</span>
            {" → "}
            <span lang="vi">{term.targetTerm}</span>
          </p>
          {term.aliases.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("studio.glossary.columns.aliases")}: {term.aliases.join(" | ")}
            </p>
          ) : null}
          {term.note ? (
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">
              {term.note}
            </p>
          ) : null}
        </div>

        {term.replacesTermId ? (
          <div className="space-y-1.5 rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning-text">
            <p className="text-xs font-semibold uppercase tracking-wide">
              {t("studio.glossary.decision.replacingSection")}
            </p>
            {replacedTerm ? (
              <p className="font-medium">
                <span lang={sourceLang}>{replacedTerm.sourceTerm}</span>
                {" → "}
                <span lang="vi">{replacedTerm.targetTerm}</span>
              </p>
            ) : (
              <p>{t("studio.glossary.decision.replacingGeneric")}</p>
            )}
          </div>
        ) : null}

        {submitError ? (
          <InlineAlert variant="error" description={submitError} />
        ) : null}

        <FormField
          label={t("studio.glossary.decision.noteLabel")}
          requirementHint="optional"
          error={noteInvalid ? t("studio.glossary.form.noteTooLongError") : undefined}
          counter={{ current: noteLength, max: 300 }}
        >
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("studio.glossary.decision.notePlaceholder")}
            rows={3}
            maxLength={320}
          />
        </FormField>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={pendingAction !== null}
          onClick={onClose}
        >
          {t("common.actions.cancel")}
        </Button>
        <Button
          type="button"
          variant="destructive"
          loading={pendingAction === "rejected"}
          disabled={pendingAction !== null || noteInvalid}
          onClick={() => void handleDecision("rejected")}
        >
          {t("studio.glossary.decision.rejectButton")}
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={pendingAction === "approved"}
          disabled={pendingAction !== null || noteInvalid}
          onClick={() => void handleDecision("approved")}
        >
          {t("studio.glossary.decision.approveButton")}
        </Button>
      </DialogFooter>
    </>
  )
}
