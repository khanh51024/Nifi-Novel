"use client"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ScaleIcon } from "lucide-react"

import { FormField } from "@/components/common/form-field"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { appealInputSchema } from "@/lib/schemas/moderation"

import {
  appealNovelDecision,
  StudioNovelsApiError,
  studioNovelsQueryKeys,
} from "./studio-novels-api"

export interface NovelAppealActionProps {
  novelId: string
  novelTitle: string
  queueId: string
  canAppeal: boolean
  onAppealed?: () => void
  className?: string
}

/**
 * Component kháng nghị tách riêng cho quyết định từ chối truyện.
 * P5-10 có thể thay thế hoàn toàn bằng ModerationNotice mà không ảnh hưởng luồng khác.
 */
export function NovelAppealAction({
  novelId,
  novelTitle,
  queueId,
  canAppeal,
  onAppealed,
  className,
}: NovelAppealActionProps) {
  const queryClient = useQueryClient()
  const [open, setOpen] = React.useState(false)
  const [submittedLocally, setSubmittedLocally] = React.useState(false)
  const [message, setMessage] = React.useState("")
  const [touched, setTouched] = React.useState(false)
  const [error, setError] = React.useState<string | undefined>(undefined)

  const validateMessage = React.useCallback((raw: string): string | undefined => {
    const trimmed = raw.trim()
    const length = [...trimmed].length
    if (length === 0) {
      return t("studio.novels.appeal.messageRequired")
    }
    if (length > 1000) {
      return t("studio.novels.appeal.messageTooLong")
    }
    const parsed = appealInputSchema.safeParse({ message: trimmed })
    if (!parsed.success) {
      return t("studio.novels.appeal.messageRequired")
    }
    return undefined
  }, [])

  const appealMutation = useMutation({
    mutationFn: (trimmedMessage: string) =>
      appealNovelDecision(queueId, { message: trimmedMessage }),
    onSuccess: async () => {
      setSubmittedLocally(true)
      setOpen(false)
      setMessage("")
      setTouched(false)
      setError(undefined)
      notify.success(t("studio.novels.appeal.successToast", { title: novelTitle }))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioNovelsQueryKeys.all }),
        queryClient.invalidateQueries({
          queryKey: studioNovelsQueryKeys.detail(novelId),
        }),
      ])
      onAppealed?.()
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        setError(err.message)
        notify.error(err.message, { requestId: err.problem.requestId })
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  if (!canAppeal || submittedLocally) {
    if (submittedLocally) {
      return (
        <span className="inline-flex items-center text-xs font-medium text-muted-foreground">
          {t("studio.novels.card.appealedLabel")}
        </span>
      )
    }
    return null
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTouched(true)
    const validationError = validateMessage(message)
    setError(validationError)
    if (validationError) {
      return
    }
    appealMutation.mutate(message.trim())
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) {
          setTouched(false)
          setError(undefined)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={className}
        >
          <ScaleIcon aria-hidden="true" className="size-3.5" />
          <span>{t("studio.novels.card.appealButton")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("studio.novels.appeal.dialogTitle")}</DialogTitle>
          <DialogDescription>
            {t("studio.novels.appeal.dialogDesc", { title: novelTitle })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <FormField
            label={t("studio.novels.appeal.messageLabel")}
            required
            hint={t("studio.novels.appeal.messageHint")}
            error={error}
            counter={{ current: [...message.trim()].length, max: 1000 }}
          >
            <Textarea
              value={message}
              rows={4}
              maxLength={1200}
              placeholder={t("studio.novels.appeal.messagePlaceholder")}
              onChange={(event) => {
                const nextValue = event.target.value
                setMessage(nextValue)
                if (touched || error) {
                  setError(validateMessage(nextValue))
                }
              }}
              onBlur={() => {
                setTouched(true)
                setError(validateMessage(message))
              }}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={appealMutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={appealMutation.isPending}
              className="min-w-32"
            >
              {appealMutation.isPending ? (
                <>
                  <Spinner size="sm" />
                  <span>{t("common.actions.loading")}</span>
                </>
              ) : (
                t("studio.novels.appeal.submitButton")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
