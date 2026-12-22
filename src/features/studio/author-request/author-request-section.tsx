"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FeatherIcon, RefreshCwIcon } from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { FormField } from "@/components/common/form-field"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import {
  formatStudioDateTime,
  StudioNovelsApiError,
} from "@/features/studio/novels/studio-novels-api"
import { authorRequestInputSchema } from "@/lib/schemas/takedown"

import {
  authorRequestQueryKeys,
  getMyAuthorRequest,
  submitAuthorRequest,
} from "./author-request-api"

function validateAuthorRequestMessage(raw: string): string | undefined {
  const parsed = authorRequestInputSchema.safeParse({ message: raw })
  if (parsed.success) {
    return undefined
  }
  const normalizedLength = [...raw.trim()].length
  if (normalizedLength < 20) {
    return t("studio.authorRequest.messageTooShort")
  }
  return t("studio.authorRequest.messageTooLong")
}

export function AuthorRequestSection() {
  const queryClient = useQueryClient()
  const [message, setMessage] = React.useState("")
  const [touched, setTouched] = React.useState(false)
  const [fieldError, setFieldError] = React.useState<string | undefined>(undefined)
  const [submitAlert, setSubmitAlert] = React.useState<string | null>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  const requestQuery = useQuery({
    queryKey: authorRequestQueryKeys.mine,
    queryFn: getMyAuthorRequest,
    retry: (failureCount, error) =>
      !(
        error instanceof StudioNovelsApiError &&
        error.status >= 400 &&
        error.status < 500
      ) && failureCount < 2,
  })

  const submitMutation = useMutation({
    mutationFn: (rawMessage: string) =>
      submitAuthorRequest({ message: rawMessage }),
    onSuccess: (created) => {
      queryClient.setQueryData(authorRequestQueryKeys.mine, created)
      setMessage("")
      setTouched(false)
      setFieldError(undefined)
      setSubmitAlert(null)
      notify.success(t("studio.authorRequest.successToast"))
    },
    onError: (err) => {
      if (err instanceof StudioNovelsApiError) {
        const msg =
          err.status === 409
            ? err.problem.detail || t("studio.authorRequest.conflictMessage")
            : err.message
        setSubmitAlert(msg)
        notify.error(msg, { requestId: err.problem.requestId })
      } else {
        setSubmitAlert(t("errors.UNKNOWN"))
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const currentRequest = requestQuery.data
  const canShowForm = !currentRequest || currentRequest.status === "rejected"
  const charCount = [...message.trim()].length

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTouched(true)
    setSubmitAlert(null)

    const error = validateAuthorRequestMessage(message)
    setFieldError(error)
    if (error) {
      textareaRef.current?.focus()
      return
    }

    submitMutation.mutate(message)
  }

  return (
    <section
      aria-labelledby="author-request-heading"
      className="mx-auto max-w-2xl space-y-6"
    >
      <Card>
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <FeatherIcon aria-hidden="true" className="size-5 shrink-0" />
            <h1
              id="author-request-heading"
              className="text-xl font-semibold tracking-tight text-foreground"
            >
              {t("studio.authorRequest.heading")}
            </h1>
          </div>
          <CardDescription>{t("studio.authorRequest.subtitle")}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {requestQuery.isPending ? (
            <LoadingState
              isLoading
              label={t("studio.authorRequest.loading")}
              skeleton={
                <div className="space-y-3">
                  <Skeleton className="h-16 w-full rounded-lg" />
                  <Skeleton className="h-28 w-full rounded-lg" />
                </div>
              }
            />
          ) : requestQuery.isError ? (
            <ErrorState
              code={
                requestQuery.error instanceof StudioNovelsApiError
                  ? requestQuery.error.problem.code
                  : "INTERNAL"
              }
              title={t("studio.authorRequest.errorTitle")}
              message={
                requestQuery.error instanceof StudioNovelsApiError
                  ? requestQuery.error.message
                  : undefined
              }
              requestId={
                requestQuery.error instanceof StudioNovelsApiError
                  ? requestQuery.error.problem.requestId
                  : undefined
              }
              onRetry={() => {
                void requestQuery.refetch()
              }}
            />
          ) : (
            <>
              {currentRequest?.status === "pending" ? (
                <div className="space-y-3">
                  <InlineAlert
                    variant="info"
                    title={t("studio.authorRequest.pendingTitle")}
                    description={t("studio.authorRequest.pendingDesc", {
                      date: formatStudioDateTime(currentRequest.createdAt),
                    })}
                  />
                  <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-sm">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("studio.authorRequest.submittedMessageLabel")}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-foreground">
                      {currentRequest.message}
                    </p>
                  </div>
                </div>
              ) : null}

              {currentRequest?.status === "approved" ? (
                <InlineAlert
                  variant="success"
                  title={t("studio.authorRequest.approvedTitle")}
                  description={t("studio.authorRequest.approvedDesc")}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => window.location.reload()}
                    >
                      <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                      <span>{t("studio.authorRequest.reloadButton")}</span>
                    </Button>
                  }
                />
              ) : null}

              {currentRequest?.status === "rejected" ? (
                <InlineAlert
                  variant="error"
                  title={t("studio.authorRequest.rejectedTitle")}
                  description={
                    <div className="space-y-1.5">
                      <p className="whitespace-pre-wrap break-words">
                        <span className="font-medium">
                          {t("studio.authorRequest.rejectedReasonLabel")}:{" "}
                        </span>
                        {currentRequest.reason?.trim() ||
                          t("studio.authorRequest.rejectedDefaultReason")}
                      </p>
                      {currentRequest.decidedAt ? (
                        <p className="text-xs opacity-85">
                          {t("studio.authorRequest.rejectedDate", {
                            date: formatStudioDateTime(currentRequest.decidedAt),
                          })}
                        </p>
                      ) : null}
                    </div>
                  }
                />
              ) : null}

              {submitAlert ? (
                <InlineAlert variant="error" description={submitAlert} />
              ) : null}

              {canShowForm ? (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <FormField
                    label={t("studio.authorRequest.messageLabel")}
                    required
                    hint={t("studio.authorRequest.messageHint")}
                    error={fieldError}
                    counter={{ current: charCount, max: 2000 }}
                  >
                    <Textarea
                      ref={textareaRef}
                      rows={5}
                      maxLength={2200}
                      value={message}
                      placeholder={t("studio.authorRequest.messagePlaceholder")}
                      onChange={(event) => {
                        const nextValue = event.target.value
                        setMessage(nextValue)
                        if (touched || fieldError) {
                          setFieldError(validateAuthorRequestMessage(nextValue))
                        }
                      }}
                      onBlur={() => {
                        setTouched(true)
                        setFieldError(validateAuthorRequestMessage(message))
                      }}
                    />
                  </FormField>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="submit"
                      disabled={submitMutation.isPending}
                      className="min-w-44"
                    >
                      {submitMutation.isPending ? (
                        <>
                          <Spinner size="sm" />
                          <span>{t("common.actions.loading")}</span>
                        </>
                      ) : currentRequest?.status === "rejected" ? (
                        t("studio.authorRequest.resubmitButton")
                      ) : (
                        t("studio.authorRequest.submitButton")
                      )}
                    </Button>
                  </div>
                </form>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
