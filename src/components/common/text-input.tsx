import * as React from "react"
import { cn } from "cn"

import { Input } from "@/components/ui/input"
import { Textarea as UiTextarea } from "@/components/ui/textarea"

export type TextInputProps = React.ComponentProps<typeof Input>

export function TextInput({ className, ...props }: TextInputProps) {
  return (
    <Input
      className={cn("min-h-9 text-sm", className)}
      {...props}
    />
  )
}

export interface TextareaProps extends React.ComponentProps<typeof UiTextarea> {
  autoResize?: boolean
}

export function Textarea({
  autoResize = true,
  className,
  onInput,
  style,
  ...props
}: TextareaProps) {
  const handleInput: NonNullable<
    React.ComponentProps<typeof UiTextarea>["onInput"]
  > = (event) => {
    if (autoResize) {
      const target = event.currentTarget
      target.style.height = "auto"
      target.style.height = `${target.scrollHeight}px`
    }
    onInput?.(event)
  }

  return (
    <UiTextarea
      onInput={handleInput}
      style={autoResize ? { overflowY: "hidden", ...style } : style}
      className={cn(
        autoResize ? "field-sizing-content min-h-24 resize-none" : "min-h-24",
        className
      )}
      {...props}
    />
  )
}
