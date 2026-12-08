"use client"

import * as React from "react"
import { cn } from "cn"
import { EyeIcon, EyeOffIcon } from "lucide-react"

import { FormField } from "@/components/common/form-field"
import { IconButton } from "@/components/common/icon-button"
import { TextInput, type TextInputProps } from "@/components/common/text-input"
import { t } from "@/components/i18n/t"

interface PasswordInputControlProps extends Omit<TextInputProps, "type"> {
  inputRef?: React.Ref<HTMLInputElement>
}

function PasswordInputControl({
  id,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  "aria-required": ariaRequired,
  inputRef,
  className,
  ...props
}: PasswordInputControlProps) {
  const [visible, setVisible] = React.useState(false)
  const toggleLabel = visible
    ? t("auth.common.hidePassword")
    : t("auth.common.showPassword")

  return (
    <div className="relative">
      <TextInput
        ref={inputRef}
        id={id}
        type={visible ? "text" : "password"}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-required={ariaRequired}
        className={cn("pr-10", className)}
        {...props}
      />
      <IconButton
        type="button"
        variant="ghost"
        size="icon-sm"
        tooltipSide="top"
        aria-pressed={visible}
        label={toggleLabel}
        onClick={() => setVisible((prev) => !prev)}
        icon={
          visible ? (
            <EyeOffIcon className="size-4" />
          ) : (
            <EyeIcon className="size-4" />
          )
        }
        className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      />
    </div>
  )
}

export interface PasswordFieldProps
  extends Omit<TextInputProps, "type" | "children"> {
  label: string
  hint?: string
  error?: string
  required?: boolean
  requirementHint?: "required" | "optional" | "none"
  inputRef?: React.Ref<HTMLInputElement>
  fieldClassName?: string
}

export function PasswordField({
  label,
  hint,
  error,
  required = true,
  requirementHint = "none",
  inputRef,
  fieldClassName,
  id,
  ...inputProps
}: PasswordFieldProps) {
  return (
    <FormField
      label={label}
      htmlFor={id}
      hint={hint}
      error={error}
      required={required}
      requirementHint={requirementHint}
      className={fieldClassName}
    >
      <PasswordInputControl id={id} inputRef={inputRef} {...inputProps} />
    </FormField>
  )
}
