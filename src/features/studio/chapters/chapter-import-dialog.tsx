"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import {
  ChevronDownIcon,
  ChevronUpIcon,
  RefreshCwIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"

import { FileDrop } from "@/components/common/file-drop"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { ProgressBar } from "@/components/common/progress-bar"
import { Spinner } from "@/components/common/spinner"
import { TextInput } from "@/components/common/text-input"
import { formatNumber, t } from "@/components/i18n/t"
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
import { Label } from "@/components/ui/label"
import { CHAPTER_IMPORT_MAX_BYTES } from "@/lib/contracts/studio"
import {
  CHAPTER_BATCH_MAX,
  CHAPTER_CONTENT_MAX,
  type ChapterDraft,
} from "@/lib/schemas/studio"
import { splitChapters } from "@/lib/studio/split-chapters"

import {
  countChapterChars,
  decodeUtf8TextFile,
  LOCAL_IMPORT_THRESHOLD_BYTES,
  splitPlainTextParagraphs,
} from "./chapter-text-utils"
import {
  createStudioChapters,
  importStudioChaptersFile,
  StudioNovelsApiError,
} from "./studio-chapters-api"

interface EditableImportChapter {
  key: string
  number?: number
  title: string
  label: string
  volume: string
  content: string
}

export interface ChapterImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  novelId: string
  onChaptersCreated: () => void
}

function toEditableRows(chapters: ChapterDraft[]): EditableImportChapter[] {
  return chapters.map((chapter, index) => ({
    key: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    number: chapter.number,
    title: chapter.title ?? "",
    label: chapter.label ?? "",
    volume: chapter.volume !== null ? String(chapter.volume) : "",
    content: chapter.content,
  }))
}

function validateAndBuildDraft(
  row: EditableImportChapter,
  displayIndex: number
): { ok: true; draft: ChapterDraft } | { ok: false; error: string } {
  const titleTrimmed = row.title.trim()
  if ([...titleTrimmed].length > 200) {
    return {
      ok: false,
      error: t("studio.chapters.import.invalidChapterMeta", {
        index: displayIndex,
        reason: t("studio.chapters.import.titleTooLongError"),
      }),
    }
  }

  const labelTrimmed = row.label.trim()
  if ([...labelTrimmed].length > 50) {
    return {
      ok: false,
      error: t("studio.chapters.import.invalidChapterMeta", {
        index: displayIndex,
        reason: t("studio.chapters.import.labelTooLongError"),
      }),
    }
  }

  let volume: number | null = null
  const volumeRaw = row.volume.trim()
  if (volumeRaw !== "") {
    if (!/^\d+$/.test(volumeRaw)) {
      return {
        ok: false,
        error: t("studio.chapters.import.invalidChapterMeta", {
          index: displayIndex,
          reason: t("studio.chapters.import.volumeRangeError"),
        }),
      }
    }
    const parsedVolume = Number(volumeRaw)
    if (
      !Number.isSafeInteger(parsedVolume) ||
      parsedVolume < 1 ||
      parsedVolume > 999
    ) {
      return {
        ok: false,
        error: t("studio.chapters.import.invalidChapterMeta", {
          index: displayIndex,
          reason: t("studio.chapters.import.volumeRangeError"),
        }),
      }
    }
    volume = parsedVolume
  }

  const charCount = countChapterChars(row.content)
  if (charCount === 0 || charCount > CHAPTER_CONTENT_MAX) {
    return {
      ok: false,
      error: t("studio.chapters.import.invalidChapterMeta", {
        index: displayIndex,
        reason: t("studio.chapters.import.contentTooLongError"),
      }),
    }
  }

  const draft: ChapterDraft = {
    title: titleTrimmed === "" ? null : titleTrimmed,
    label: labelTrimmed === "" ? null : labelTrimmed,
    volume,
    content: row.content,
    ...(row.number !== undefined ? { number: row.number } : {}),
  }

  return { ok: true, draft }
}

export function ChapterImportDialog({
  open,
  onOpenChange,
  novelId,
  onChaptersCreated,
}: ChapterImportDialogProps) {
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [parsingMode, setParsingMode] = React.useState<
    "idle" | "local" | "server"
  >("idle")
  const [parseError, setParseError] = React.useState<string | null>(null)
  const [warnings, setWarnings] = React.useState<string[]>([])
  const [truncated, setTruncated] = React.useState(false)
  const [rows, setRows] = React.useState<EditableImportChapter[]>([])
  const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(
    () => new Set()
  )

  const [isCreating, setIsCreating] = React.useState(false)
  const [batchProgress, setBatchProgress] = React.useState<{
    done: number
    total: number
  } | null>(null)
  const [createdInSession, setCreatedInSession] = React.useState(0)
  const [batchError, setBatchError] = React.useState<string | null>(null)

  const resetAll = React.useCallback(() => {
    setSelectedFile(null)
    setParsingMode("idle")
    setParseError(null)
    setWarnings([])
    setTruncated(false)
    setRows([])
    setExpandedKeys(new Set())
    setIsCreating(false)
    setBatchProgress(null)
    setCreatedInSession(0)
    setBatchError(null)
  }, [])

  const handleOpenChange = (nextOpen: boolean) => {
    if (isCreating || parsingMode !== "idle") return
    if (!nextOpen) {
      resetAll()
    }
    onOpenChange(nextOpen)
  }

  const handleFileSelect = async (file: File | null) => {
    setSelectedFile(file)
    setParseError(null)
    setWarnings([])
    setTruncated(false)
    setRows([])
    setExpandedKeys(new Set())
    setBatchError(null)
    setCreatedInSession(0)
    setBatchProgress(null)

    if (!file) return

    try {
      if (file.size <= LOCAL_IMPORT_THRESHOLD_BYTES) {
        setParsingMode("local")
        let text: string
        try {
          text = await decodeUtf8TextFile(file)
        } catch {
          setParseError(t("studio.chapters.import.invalidUtf8"))
          return
        }
        const result = splitChapters(text)
        setWarnings(result.warnings)
        setTruncated(result.truncated)
        if (result.chapters.length === 0) {
          setParseError(t("studio.chapters.import.emptyResult"))
          return
        }
        setRows(toEditableRows(result.chapters))
      } else {
        setParsingMode("server")
        const result = await importStudioChaptersFile(novelId, file)
        setWarnings(result.warnings)
        setTruncated(result.truncated)
        if (result.chapters.length === 0) {
          setParseError(t("studio.chapters.import.emptyResult"))
          return
        }
        setRows(toEditableRows(result.chapters))
      }
    } catch (error) {
      if (error instanceof StudioNovelsApiError) {
        setParseError(error.message)
      } else {
        setParseError(t("studio.chapters.import.invalidUtf8"))
      }
    } finally {
      setParsingMode("idle")
    }
  }

  const updateRow = (
    key: string,
    patch: Partial<Pick<EditableImportChapter, "title" | "label" | "volume">>
  ) => {
    setRows((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item))
    )
    setBatchError(null)
  }

  const removeRow = (key: string) => {
    setRows((prev) => prev.filter((item) => item.key !== key))
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
    setBatchError(null)
  }

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const handleCreateBatches = async () => {
    if (rows.length === 0 || isCreating) return

    const prepared: Array<{ key: string; draft: ChapterDraft }> = []
    for (let i = 0; i < rows.length; i += 1) {
      const validated = validateAndBuildDraft(rows[i], i + 1)
      if (!validated.ok) {
        setBatchError(validated.error)
        return
      }
      prepared.push({ key: rows[i].key, draft: validated.draft })
    }

    setBatchError(null)
    setIsCreating(true)
    const totalToCreate = prepared.length
    let doneInRun = 0
    let totalCreatedSoFar = createdInSession
    setBatchProgress({ done: 0, total: totalToCreate })

    try {
      for (
        let offset = 0;
        offset < prepared.length;
        offset += CHAPTER_BATCH_MAX
      ) {
        const chunk = prepared.slice(offset, offset + CHAPTER_BATCH_MAX)
        await createStudioChapters(novelId, {
          chapters: chunk.map((entry) => entry.draft),
        })

        const createdKeys = new Set(chunk.map((entry) => entry.key))
        doneInRun += chunk.length
        totalCreatedSoFar += chunk.length
        setCreatedInSession(totalCreatedSoFar)
        setBatchProgress({ done: doneInRun, total: totalToCreate })
        // Bỏ ngay các chương đã tạo thành công khỏi bảng xem trước để tránh tạo trùng khi thử lại
        setRows((prev) => prev.filter((item) => !createdKeys.has(item.key)))
        onChaptersCreated()
      }

      notify.success(
        t("studio.chapters.import.createSuccess", {
          count: formatNumber(totalCreatedSoFar),
        })
      )
      resetAll()
      onOpenChange(false)
    } catch (error) {
      const message =
        error instanceof StudioNovelsApiError
          ? error.message
          : t("common.states.errorTitle")
      setBatchError(message)
      notify.error(message)
    } finally {
      setIsCreating(false)
    }
  }

  const isParsing = parsingMode !== "idle"

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t("studio.chapters.import.dialogTitle")}</DialogTitle>
          <DialogDescription>
            {t("studio.chapters.import.dialogDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="space-y-1.5">
            <Label htmlFor="studio-chapters-import-file">
              {t("studio.chapters.import.fileLabel")}
            </Label>
            <FileDrop
              id="studio-chapters-import-file"
              accept=".txt,text/plain"
              acceptLabel=".txt"
              maxSize={CHAPTER_IMPORT_MAX_BYTES}
              value={selectedFile}
              onFileSelect={(file) => void handleFileSelect(file)}
              disabled={isParsing || isCreating}
              error={parseError ?? undefined}
            />
          </div>

          {isParsing ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
            >
              <Spinner size="sm" />
              <span>
                {parsingMode === "local"
                  ? t("studio.chapters.import.parsingLocal")
                  : t("studio.chapters.import.parsingServer")}
              </span>
            </div>
          ) : null}

          {warnings.length > 0 || truncated ? (
            <InlineAlert
              variant="warning"
              title={t("studio.chapters.import.warningsTitle")}
              description={
                <div className="space-y-1.5">
                  {truncated ? (
                    <p className="font-medium">
                      {t("studio.chapters.import.truncatedNotice")}
                    </p>
                  ) : null}
                  {warnings.length > 0 ? (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {warnings.map((warning, idx) => (
                        <li key={idx} className="break-words">
                          {warning}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              }
            />
          ) : null}

          {batchError ? (
            <InlineAlert
              variant="error"
              title={
                createdInSession > 0
                  ? t("studio.chapters.import.partialErrorTitle")
                  : t("common.states.errorTitle")
              }
              description={
                <div className="space-y-1">
                  <p className="break-words">{batchError}</p>
                  {createdInSession > 0 && rows.length > 0 ? (
                    <p>
                      {t("studio.chapters.import.partialErrorDesc", {
                        created: formatNumber(createdInSession),
                        remaining: formatNumber(rows.length),
                      })}
                    </p>
                  ) : null}
                </div>
              }
            />
          ) : null}

          {isCreating && batchProgress ? (
            <ProgressBar
              value={batchProgress.done}
              max={batchProgress.total}
              label={t("studio.chapters.import.batchProgressLabel", {
                done: formatNumber(batchProgress.done),
                total: formatNumber(batchProgress.total),
              })}
            />
          ) : null}

          {rows.length > 0 ? (
            <div className="space-y-3">
              <p className="text-sm font-medium text-foreground">
                {t("studio.chapters.import.previewSummary", {
                  count: formatNumber(rows.length),
                })}
              </p>

              <div className="space-y-3">
                {rows.map((row, index) => {
                  const charCount = countChapterChars(row.content)
                  const isExpanded = expandedKeys.has(row.key)
                  const paragraphs = isExpanded
                    ? splitPlainTextParagraphs(row.content)
                    : []
                  const titleInputId = `import-title-${row.key}`
                  const labelInputId = `import-label-${row.key}`
                  const volumeInputId = `import-volume-${row.key}`

                  return (
                    <div
                      key={row.key}
                      className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="tabular-nums">
                            {row.number !== undefined
                              ? t("studio.chapters.defaultTitle", {
                                  number: row.number,
                                })
                              : t("studio.chapters.import.chapterItemLabel", {
                                  index: index + 1,
                                })}
                          </Badge>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {t("studio.chapters.charCount", {
                              count: formatNumber(charCount),
                            })}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(row.key)}
                            disabled={isCreating}
                          >
                            {isExpanded ? (
                              <ChevronUpIcon
                                aria-hidden="true"
                                className="size-3.5"
                              />
                            ) : (
                              <ChevronDownIcon
                                aria-hidden="true"
                                className="size-3.5"
                              />
                            )}
                            <span>
                              {isExpanded
                                ? t("studio.chapters.import.hideContentToggle")
                                : t(
                                    "studio.chapters.import.previewContentToggle"
                                  )}
                            </span>
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isCreating}
                            aria-label={t(
                              "studio.chapters.import.removeChapter"
                            )}
                            onClick={() => removeRow(row.key)}
                            className="text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                          >
                            <Trash2Icon
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-12">
                        <div className="space-y-1 sm:col-span-6">
                          <Label htmlFor={titleInputId} className="text-xs">
                            {t("studio.chapters.import.titleLabel")}
                          </Label>
                          <TextInput
                            id={titleInputId}
                            value={row.title}
                            maxLength={200}
                            disabled={isCreating}
                            placeholder={t(
                              "studio.chapters.import.titlePlaceholder"
                            )}
                            onChange={(event) =>
                              updateRow(row.key, { title: event.target.value })
                            }
                          />
                        </div>

                        <div className="space-y-1 sm:col-span-4">
                          <Label htmlFor={labelInputId} className="text-xs">
                            {t("studio.chapters.import.labelField")}
                          </Label>
                          <TextInput
                            id={labelInputId}
                            value={row.label}
                            maxLength={50}
                            disabled={isCreating}
                            placeholder={t(
                              "studio.chapters.import.labelPlaceholder"
                            )}
                            onChange={(event) =>
                              updateRow(row.key, { label: event.target.value })
                            }
                          />
                        </div>

                        <div className="space-y-1 sm:col-span-2">
                          <Label htmlFor={volumeInputId} className="text-xs">
                            {t("studio.chapters.import.volumeField")}
                          </Label>
                          <TextInput
                            id={volumeInputId}
                            inputMode="numeric"
                            value={row.volume}
                            disabled={isCreating}
                            placeholder={t(
                              "studio.chapters.import.volumePlaceholder"
                            )}
                            onChange={(event) =>
                              updateRow(row.key, { volume: event.target.value })
                            }
                          />
                        </div>
                      </div>

                      {isExpanded ? (
                        <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border border-border bg-muted/30 p-3 text-sm leading-relaxed text-foreground">
                          {paragraphs.map((paragraph, pIdx) => (
                            <p
                              key={pIdx}
                              className="whitespace-pre-line break-words"
                            >
                              {paragraph}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={isCreating || isParsing}
            onClick={() => handleOpenChange(false)}
          >
            {t("studio.chapters.import.closeButton")}
          </Button>
          <Button
            type="button"
            disabled={rows.length === 0 || isCreating || isParsing}
            onClick={() => void handleCreateBatches()}
          >
            {isCreating ? (
              <>
                <Spinner size="sm" />
                <span>
                  {t("studio.chapters.import.creatingLabel", {
                    done: formatNumber(batchProgress?.done ?? 0),
                    total: formatNumber(batchProgress?.total ?? rows.length),
                  })}
                </span>
              </>
            ) : batchError && rows.length > 0 ? (
              <>
                <RefreshCwIcon aria-hidden="true" className="size-4" />
                <span>
                  {t("studio.chapters.import.retryButton", {
                    count: formatNumber(rows.length),
                  })}
                </span>
              </>
            ) : (
              <>
                <UploadIcon aria-hidden="true" className="size-4" />
                <span>
                  {t("studio.chapters.import.createButton", {
                    count: formatNumber(rows.length),
                  })}
                </span>
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
