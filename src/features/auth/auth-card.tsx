"use client"

import * as React from "react"
import { cn } from "cn"

import { FormErrorSummary } from "@/components/common/form-field"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export interface AuthCardProps {
  title: string
  description?: string
  topAlert?: React.ReactNode
  errorSummary?: Array<{ id?: string; message: string }>
  errorSummaryRef?: React.RefObject<HTMLDivElement | null>
  footer?: React.ReactNode
  className?: string
  children: React.ReactNode
}

export function AuthCard({
  title,
  description,
  topAlert,
  errorSummary,
  errorSummaryRef,
  footer,
  className,
  children,
}: AuthCardProps) {
  return (
    <Card className={cn("w-full shadow-sm", className)}>
      <CardHeader className="space-y-1.5">
        <CardTitle>
          <h1 className="font-heading text-xl font-semibold tracking-tight text-card-foreground">
            {title}
          </h1>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>

      <CardContent className="space-y-4">
        {topAlert}
        {errorSummary && errorSummary.length > 0 ? (
          <div ref={errorSummaryRef} tabIndex={-1} className="outline-none">
            <FormErrorSummary errors={errorSummary} />
          </div>
        ) : null}
        {children}
      </CardContent>

      {footer ? (
        <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          {footer}
        </CardFooter>
      ) : null}
    </Card>
  )
}
