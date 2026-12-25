"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { DownloadIcon, RefreshCwIcon } from "lucide-react"

import { FileDrop } from "@/components/common/file-drop"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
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
  createSampleCsvContent,
  CSV_MAX_BYTES,
  type CsvPreviewResult,
} from "@/features/studio/glossary/csv-preview"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import {
  termImportResultSchema,
  type TermImportResult,
} from "@/lib/contracts/glossary"
import { parseCsvPreviewFile } from "@/lib/workers/csv-preview-client"
import {
  InvalidUtf8Error,
  isWorkerAbortError,
  WorkerTimeoutError,
} from "@/lib/workers/run-worker-task"

export interface CsvImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  glossaryId: string | null
  onImported: (result: TermImportResult) => Promise<void> | void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}

export function CsvImportDialog({
  open,
  onOpenChange,
  glossaryId,
  onImported,
  returnFocusToRef,
}: CsvImportDialogProps) {
  const [file, setFile] = React.useState<File | null>(null)
  const [preview, setPreview] = React.useState<CsvPreviewResult | null>(null)
  const [isParsingPreview, setIsParsingPreview] = React.useState(false)
  const [previewError, setPreviewError] = React.useState<string | null>(null)
  const [previewTimedOut, setPreviewTimedOut] = React.useState(false)
  const [importResult, setImportResult] = React.useState<TermImportResult | null>(null)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [isPending, setIsPending] = React.useState(false)

  const previewAbortRef = React.useRef<AbortController | null>(null)
  const previewRunIdRef = React.useRef(0)

  const cancelPendingPreview = React.useCallback(() => {
    previewRunIdRef.current += 1
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
  }, [])

  React.useEffect(() => {
    return () => {
      cancelPendingPreview()
    }
  }, [cancelPendingPreview])

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        cancelPendingPreview()
        setFile(null)
        setPreview(null)
        setIsParsingPreview(false)
        setPreviewError(null)
        setPreviewTimedOut(false)
        setImportResult(null)
        setSubmitError(null)
      }
      onOpenChange(nextOpen)
    },
    [cancelPendingPreview, onOpenChange]
  )

  const runPreviewParse = React.useCallback(
    async (nextFile: File) => {
      cancelPendingPreview()
      const controller = new AbortController()
      previewAbortRef.current = controller
      const runId = previewRunIdRef.current

      setPreview(null)
      setPreviewError(null)
      setPreviewTimedOut(false)
      setIsParsingPreview(true)

      try {
        const outcome = await parseCsvPreviewFile(nextFile, {
          signal: controller.signal,
        })
        if (previewRunIdRef.current !== runId) return
        setPreview(outcome.result)
      } catch (error) {
        if (isWorkerAbortError(error) || previewRunIdRef.current !== runId) {
          return
        }
        if (error instanceof WorkerTimeoutError) {
          setPreviewTimedOut(true)
          setPreviewError(t("studio.glossary.csv.parseTimeout"))
        } else if (error instanceof InvalidUtf8Error) {
          setPreviewError(t("studio.glossary.csv.invalidUtf8"))
        } else {
          setPreviewError(t("studio.glossary.csv.invalidUtf8"))
        }
      } finally {
        if (previewRunIdRef.current === runId) {
          setIsParsingPreview(false)
        }
      }
    },
    [cancelPendingPreview]
  )

  const handleFileSelect = (nextFile: File | null) => {
    setFile(nextFile)
    setImportResult(null)
    setSubmitError(null)
    if (!nextFile) {
      cancelPendingPreview()
      setPreview(null)
      setIsParsingPreview(false)
      setPreviewError(null)
      setPreviewTimedOut(false)
      return
    }
    void runPreviewParse(nextFile)
  }

  const handleDownloadSample = () => {
    const content = createSampleCsvContent()
    const blob = new Blob([content], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = t("studio.glossary.csv.sampleFilename")
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleSubmit = async () => {
    if (!glossaryId || !file || isPending) return
    setSubmitError(null)
    setIsPending(true)

    try {
      const raw = await studioRequest<unknown>(
        `/api/v1/glossaries/${encodeURIComponent(glossaryId)}/import`,
        {
          method: "POST",
          headers: { "Content-Type": "text/csv" },
          body: file,
          fallbackError: t("errors.VALIDATION_FAILED"),
        }
      )

      const parsed = termImportResultSchema.parse(raw)
      setImportResult(parsed)

      if (parsed.inserted > 0) {
        notify.success(
          t("studio.glossary.csv.successToast", {
            inserted: formatNumber(parsed.inserted),
          })
        )
        await onImported(parsed)
      }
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusToRef?.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("studio.glossary.csv.title")}</DialogTitle>
          <DialogDescription>
            {t("studio.glossary.csv.desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!glossaryId ? (
            <InlineAlert
              variant="warning"
              description={t("studio.glossary.csv.needGlossaryWarning")}
            />
          ) : null}

          <InlineAlert
            variant="info"
            title={t("studio.glossary.csv.rulesTitle")}
            description={t("studio.glossary.csv.rulesDesc")}
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadSample}
              >
                <DownloadIcon aria-hidden="true" className="size-3.5" />
                <span>{t("studio.glossary.csv.downloadSample")}</span>
              </Button>
            }
          />

          <FileDrop
            accept=".csv,text/csv"
            maxSize={CSV_MAX_BYTES}
            value={file}
            onFileSelect={handleFileSelect}
            disabled={!glossaryId || isPending}
          />

          {isParsingPreview ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
            >
              <Spinner size="sm" />
              <span>{t("studio.glossary.csv.parsingPreview")}</span>
            </div>
          ) : null}

          {previewError && !isParsingPreview ? (
            <InlineAlert
              variant="error"
              description={previewError}
              action={
                previewTimedOut && file ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void runPreviewParse(file)}
                  >
                    <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("studio.glossary.csv.retryParseButton")}</span>
                  </Button>
                ) : undefined
              }
            />
          ) : null}

          {preview ? (
            <div className="space-y-2">
              {!preview.headerValid ? (
                <InlineAlert
                  variant="error"
                  description={t("studio.glossary.csv.headerMismatch")}
                />
              ) : null}
              {preview.tooManyRows ? (
                <InlineAlert
                  variant="error"
                  description={t("studio.glossary.csv.tooManyRows")}
                />
              ) : null}

              {preview.previewRows.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("studio.glossary.csv.previewTitle", {
                      count: formatNumber(preview.previewRows.length),
                    })}
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                      <thead className="bg-muted/60 text-muted-foreground">
                        <tr>
                          <th className="px-2.5 py-2 font-medium">#</th>
                          {preview.header.map((col, index) => (
                            <th key={`${col}-${index}`} className="px-2.5 py-2 font-medium">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {preview.previewRows.map((row) => (
                          <tr key={row.line}>
                            <td className="px-2.5 py-1.5 font-mono text-muted-foreground">
                              {row.line}
                            </td>
                            {row.cells.map((cell, cellIdx) => (
                              <td
                                key={`${row.line}-${cellIdx}`}
                                className="max-w-40 truncate px-2.5 py-1.5 text-foreground"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("studio.glossary.csv.previewEmpty")}
                </p>
              )}
            </div>
          ) : null}

          {submitError ? (
            <InlineAlert variant="error" description={submitError} />
          ) : null}

          {importResult ? (
            <div aria-live="polite" className="space-y-2">
              <InlineAlert
                variant={importResult.errors.length > 0 ? "warning" : "success"}
                description={t("studio.glossary.csv.resultSummary", {
                  inserted: formatNumber(importResult.inserted),
                  skipped: formatNumber(importResult.skipped),
                  errorCount: formatNumber(importResult.errors.length),
                })}
              />
              {importResult.errors.length > 0 ? (
                <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-destructive-border bg-destructive-bg/40 p-3 text-xs text-destructive-text">
                  {importResult.errors.map((err, idx) => (
                    <li key={`${err.line}-${idx}`}>
                      <span className="font-semibold">
                        {t("studio.glossary.csv.lineLabel", {
                          line: formatNumber(err.line),
                        })}
                        :
                      </span>{" "}
                      <span>{err.message}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            {t("common.actions.close")}
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={isPending}
            disabled={!glossaryId || !file || isPending || isParsingPreview}
            onClick={() => void handleSubmit()}
          >
            {t("studio.glossary.csv.submitButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
