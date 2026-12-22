"use client"

import "@/components/i18n/register-studio"

import * as React from "react"

import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import {
  termProposeInputSchema,
  termTypeSchema,
  type GlossaryTerm,
  type GlossaryTermCreated,
  type TermProposeInput,
  type TermType,
} from "@/lib/contracts/glossary"

export interface TermFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  glossaryId: string | null
  novelId: string
  editingTerm: GlossaryTerm | null
  onSaved: (created: GlossaryTermCreated, input: TermProposeInput) => Promise<void> | void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

const TERM_TYPES: readonly TermType[] = termTypeSchema.options

function parseAliases(raw: string): string[] {
  return raw
    .split(/[|,]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function TermFormDialog({
  open,
  onOpenChange,
  glossaryId,
  novelId,
  editingTerm,
  onSaved,
  returnFocusToRef,
}: TermFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
        {open ? (
          <TermFormBody
            key={editingTerm?.id ?? "create"}
            glossaryId={glossaryId}
            novelId={novelId}
            editingTerm={editingTerm}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function TermFormBody({
  glossaryId,
  novelId,
  editingTerm,
  onClose,
  onSaved,
}: {
  glossaryId: string | null
  novelId: string
  editingTerm: GlossaryTerm | null
  onClose: () => void
  onSaved: (created: GlossaryTermCreated, input: TermProposeInput) => Promise<void> | void
}) {
  const [sourceTerm, setSourceTerm] = React.useState(editingTerm?.sourceTerm ?? "")
  const [targetTerm, setTargetTerm] = React.useState(editingTerm?.targetTerm ?? "")
  const [termType, setTermType] = React.useState<TermType>(
    editingTerm?.termType ?? "other"
  )
  const [aliasesText, setAliasesText] = React.useState(
    editingTerm?.aliases.join(" | ") ?? ""
  )
  const [priorityText, setPriorityText] = React.useState(
    String(editingTerm?.priority ?? 50)
  )
  const [note, setNote] = React.useState(editingTerm?.note ?? "")

  const [errors, setErrors] = React.useState<{
    sourceTerm?: string
    targetTerm?: string
    aliases?: string
    priority?: string
    note?: string
  }>({})
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const validateSingleField = (
    field: "sourceTerm" | "targetTerm" | "aliases" | "priority" | "note"
  ) => {
    setErrors((prev) => {
      const next = { ...prev }
      if (field === "sourceTerm") {
        const val = sourceTerm.trim()
        next.sourceTerm =
          val.length >= 1 && [...val].length <= 100
            ? undefined
            : t("studio.glossary.form.sourceRequiredError")
      } else if (field === "targetTerm") {
        const val = targetTerm.trim()
        next.targetTerm =
          val.length >= 1 && [...val].length <= 100
            ? undefined
            : t("studio.glossary.form.targetRequiredError")
      } else if (field === "aliases") {
        const list = parseAliases(aliasesText)
        next.aliases =
          list.length <= 10 ? undefined : t("studio.glossary.form.aliasesMaxError")
      } else if (field === "priority") {
        const trimmed = priorityText.trim()
        const num = trimmed === "" ? 50 : Number(trimmed)
        next.priority =
          Number.isInteger(num) && num >= 0 && num <= 100
            ? undefined
            : t("studio.glossary.form.priorityError")
      } else if (field === "note") {
        next.note =
          [...note.trim()].length <= 300
            ? undefined
            : t("studio.glossary.form.noteTooLongError")
      }
      return next
    })
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending) return

    const trimmedSource = sourceTerm.trim()
    const trimmedTarget = targetTerm.trim()
    const aliases = parseAliases(aliasesText)
    const trimmedPriority = priorityText.trim()
    const parsedPriority = trimmedPriority === "" ? 50 : Number(trimmedPriority)
    const trimmedNote = note.trim()

    const fieldErrors: typeof errors = {}
    if (!trimmedSource || [...trimmedSource].length > 100) {
      fieldErrors.sourceTerm = t("studio.glossary.form.sourceRequiredError")
    }
    if (!trimmedTarget || [...trimmedTarget].length > 100) {
      fieldErrors.targetTerm = t("studio.glossary.form.targetRequiredError")
    }
    if (aliases.length > 10) {
      fieldErrors.aliases = t("studio.glossary.form.aliasesMaxError")
    }
    if (!Number.isInteger(parsedPriority) || parsedPriority < 0 || parsedPriority > 100) {
      fieldErrors.priority = t("studio.glossary.form.priorityError")
    }
    if ([...trimmedNote].length > 300) {
      fieldErrors.note = t("studio.glossary.form.noteTooLongError")
    }

    if (Object.values(fieldErrors).some(Boolean)) {
      setErrors(fieldErrors)
      return
    }

    const candidate: TermProposeInput = {
      sourceTerm: trimmedSource,
      targetTerm: trimmedTarget,
      termType,
      aliases,
      priority: parsedPriority,
      ...(trimmedNote ? { note: trimmedNote } : {}),
      ...(editingTerm ? { replacesTermId: editingTerm.id } : {}),
    }

    const parsed = termProposeInputSchema.safeParse(candidate)
    if (!parsed.success) {
      setSubmitError(t("errors.VALIDATION_FAILED"))
      return
    }

    setErrors({})
    setSubmitError(null)
    setIsPending(true)

    const targetPathId = glossaryId ?? novelId
    try {
      const created = await studioRequest<GlossaryTermCreated>(
        `/api/v1/glossaries/${encodeURIComponent(targetPathId)}/terms`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
          fallbackError: t("errors.VALIDATION_FAILED"),
        }
      )

      notify.success(
        editingTerm
          ? t("studio.glossary.form.editSuccess", {
              source: parsed.data.sourceTerm,
              target: parsed.data.targetTerm,
            })
          : t("studio.glossary.form.createSuccess", {
              source: parsed.data.sourceTerm,
              target: parsed.data.targetTerm,
            })
      )
      await onSaved(created, parsed.data)
      onClose()
    } catch (error) {
      if (error instanceof StudioApiError) {
        setSubmitError(error.message)
        notify.fromProblem(error.problem)
      } else {
        setSubmitError(t("errors.UNKNOWN"))
      }
    } finally {
      setIsPending(false)
    }
  }

  const noteLength = [...note.trim()].length

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>
          {editingTerm
            ? t("studio.glossary.form.editTitle")
            : t("studio.glossary.form.createTitle")}
        </DialogTitle>
        <DialogDescription>
          {editingTerm
            ? t("studio.glossary.form.editDesc")
            : t("studio.glossary.form.createDesc")}
        </DialogDescription>
      </DialogHeader>

      {submitError ? (
        <InlineAlert variant="error" description={submitError} />
      ) : null}

      <FormField
        label={t("studio.glossary.form.sourceLabel")}
        requirementHint="required"
        error={errors.sourceTerm}
      >
        <TextInput
          value={sourceTerm}
          onChange={(event) => {
            setSourceTerm(event.target.value)
            if (errors.sourceTerm) setErrors((p) => ({ ...p, sourceTerm: undefined }))
          }}
          onBlur={() => validateSingleField("sourceTerm")}
          placeholder={t("studio.glossary.form.sourcePlaceholder")}
          maxLength={105}
        />
      </FormField>

      <FormField
        label={t("studio.glossary.form.targetLabel")}
        requirementHint="required"
        error={errors.targetTerm}
      >
        <TextInput
          value={targetTerm}
          onChange={(event) => {
            setTargetTerm(event.target.value)
            if (errors.targetTerm) setErrors((p) => ({ ...p, targetTerm: undefined }))
          }}
          onBlur={() => validateSingleField("targetTerm")}
          placeholder={t("studio.glossary.form.targetPlaceholder")}
          maxLength={105}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("studio.glossary.form.typeLabel")}>
          <Select
            value={termType}
            onValueChange={(value) => setTermType(value as TermType)}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TERM_TYPES.map((typeOption) => (
                <SelectItem key={typeOption} value={typeOption}>
                  {t(`studio.glossary.types.${typeOption}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <FormField
          label={t("studio.glossary.form.priorityLabel")}
          hint={t("studio.glossary.form.priorityHint")}
          error={errors.priority}
        >
          <TextInput
            type="number"
            min={0}
            max={100}
            value={priorityText}
            onChange={(event) => {
              setPriorityText(event.target.value)
              if (errors.priority) setErrors((p) => ({ ...p, priority: undefined }))
            }}
            onBlur={() => validateSingleField("priority")}
          />
        </FormField>
      </div>

      <FormField
        label={t("studio.glossary.form.aliasesLabel")}
        hint={t("studio.glossary.form.aliasesHint")}
        error={errors.aliases}
      >
        <TextInput
          value={aliasesText}
          onChange={(event) => {
            setAliasesText(event.target.value)
            if (errors.aliases) setErrors((p) => ({ ...p, aliases: undefined }))
          }}
          onBlur={() => validateSingleField("aliases")}
          placeholder={t("studio.glossary.form.aliasesPlaceholder")}
        />
      </FormField>

      <FormField
        label={t("studio.glossary.form.noteLabel")}
        requirementHint="optional"
        error={errors.note}
        counter={{ current: noteLength, max: 300 }}
      >
        <Textarea
          value={note}
          onChange={(event) => {
            setNote(event.target.value)
            if (errors.note) setErrors((p) => ({ ...p, note: undefined }))
          }}
          onBlur={() => validateSingleField("note")}
          placeholder={t("studio.glossary.form.notePlaceholder")}
          rows={3}
          maxLength={320}
        />
      </FormField>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={onClose}
        >
          {t("common.actions.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={isPending}>
          {editingTerm
            ? t("studio.glossary.form.submitEdit")
            : t("studio.glossary.form.submitCreate")}
        </Button>
      </DialogFooter>
    </form>
  )
}
