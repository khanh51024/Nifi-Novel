"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

type ButtonBaseProps = Omit<React.ComponentProps<typeof Button>, "children" | "asChild">

export interface IconButtonProps extends ButtonBaseProps {
  label: string
  shortcut?: string
  tooltipSide?: "top" | "right" | "bottom" | "left"
  icon: React.ReactNode
}

export function IconButton({
  label,
  shortcut,
  tooltipSide = "top",
  icon,
  size = "icon",
  variant = "ghost",
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type={type}
          variant={variant}
          size={size}
          aria-label={label}
          {...props}
        >
          <span aria-hidden="true" className="inline-flex items-center justify-center">
            {icon}
          </span>
          <span className="sr-only">{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide}>
        <span>{label}</span>
        {shortcut ? (
          <kbd
            data-slot="kbd"
            className="rounded border border-background/25 bg-background/15 px-1 py-0.5 font-mono text-[0.6875rem]"
          >
            {shortcut}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}
