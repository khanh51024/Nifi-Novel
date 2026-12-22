"use client"

import * as React from "react"

import { FormField } from "@/components/common/form-field"
import { TextInput } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

export interface ConfirmDialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger?: React.ReactNode
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  requireTyping?: string
  loading?: boolean
  returnFocusToRef?: React.RefObject<HTMLElement | null>
  onConfirm: () => unknown
}

export function ConfirmDialog({
  open: controlledOpen,
  onOpenChange,
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  requireTyping,
  loading = false,
  returnFocusToRef,
  onConfirm,
}: ConfirmDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false)
  const [typedText, setTypedText] = React.useState("")
  const cancelRef = React.useRef<HTMLButtonElement>(null)

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setTypedText("")
    }
    if (!isControlled) {
      setUncontrolledOpen(nextOpen)
    }
    onOpenChange?.(nextOpen)
  }

  const canConfirm =
    !loading &&
    (requireTyping === undefined || typedText.trim() === requireTyping.trim())

  const handleConfirmClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!canConfirm) {
      event.preventDefault()
      return
    }
    void onConfirm()
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent
        onEscapeKeyDown={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          cancelRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {requireTyping ? (
          <FormField
            label={t("common.dialog.typeToConfirmLabel", {
              expected: requireTyping,
            })}
          >
            <TextInput
              value={typedText}
              onChange={(event) => setTypedText(event.target.value)}
              placeholder={t("common.dialog.typeToConfirmPlaceholder")}
              autoComplete="off"
            />
          </FormField>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef} disabled={loading}>
            {cancelLabel ?? t("common.actions.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={!canConfirm}
            onClick={handleConfirmClick}
          >
            {loading ? t("common.actions.loading") : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
