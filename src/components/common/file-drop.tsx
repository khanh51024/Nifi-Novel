"use client"

import * as React from "react"
import { cn } from "cn"
import { AlertCircleIcon, FileTextIcon, Trash2Icon, UploadIcon } from "lucide-react"

import { IconButton } from "@/components/common/icon-button"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

export interface FileDropProps {
  id?: string
  accept?: string
  /** Nhãn định dạng dễ đọc (mặc định: chuỗi accept). */
  acceptLabel?: string
  maxSize?: number
  value?: File | null
  onFileSelect: (file: File | null) => void
  disabled?: boolean
  error?: string
  className?: string
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${formatNumber(bytes)} B`
  }
  const kb = bytes / 1024
  if (kb < 1024) {
    return `${formatNumber(Math.round(kb))} KB`
  }
  const mb = kb / 1024
  return `${formatNumber(mb, { maximumFractionDigits: 1 })} MB`
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept) return true
  const tokens = accept
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  if (tokens.length === 0) return true

  const fileName = file.name.toLowerCase()
  const mimeType = file.type.toLowerCase()

  return tokens.some((token) => {
    if (token.startsWith(".")) {
      return fileName.endsWith(token)
    }
    if (token.endsWith("/*")) {
      const prefix = token.slice(0, -1)
      return mimeType.startsWith(prefix)
    }
    return mimeType === token
  })
}

export function FileDrop({
  id,
  accept,
  acceptLabel,
  maxSize,
  value,
  onFileSelect,
  disabled = false,
  error: externalError,
  className,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: FileDropProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const [localError, setLocalError] = React.useState<string | null>(null)

  const displayError = externalError ?? localError

  const validateAndEmit = (file: File | undefined) => {
    if (!file) return

    if (!matchesAccept(file, accept)) {
      setLocalError(
        t("common.fileDrop.invalidType", { accept: acceptLabel ?? accept ?? "*" })
      )
      return
    }

    if (maxSize !== undefined && file.size > maxSize) {
      setLocalError(
        t("common.fileDrop.tooLarge", { maxSize: formatFileSize(maxSize) })
      )
      return
    }

    setLocalError(null)
    onFileSelect(file)
  }

  const openPicker = () => {
    if (!disabled) {
      inputRef.current?.click()
    }
  }

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    validateAndEmit(file)
    event.target.value = ""
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (disabled) return
    validateAndEmit(event.dataTransfer.files?.[0])
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-5 text-center transition-colors",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-border bg-card/50",
          (displayError || ariaInvalid) && "border-destructive-border bg-destructive-bg/40",
          disabled && "cursor-not-allowed opacity-60"
        )}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={handleInputChange}
          aria-invalid={Boolean(displayError || ariaInvalid)}
          aria-describedby={ariaDescribedBy}
          className="sr-only"
        />

        <UploadIcon
          aria-hidden="true"
          className="size-6 text-muted-foreground"
        />

        <p className="text-sm font-medium text-foreground">
          {t("common.fileDrop.prompt")}
        </p>

        {accept || maxSize ? (
          <p className="text-xs text-muted-foreground">
            {t("common.fileDrop.hint", {
              accept: acceptLabel ?? accept ?? "*",
              maxSize: maxSize ? formatFileSize(maxSize) : "—",
            })}
          </p>
        ) : null}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={openPicker}
          className="mt-1"
        >
          {value ? t("common.actions.changeFile") : t("common.actions.chooseFile")}
        </Button>
      </div>

      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            <FileTextIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="truncate font-medium text-foreground">
              {t("common.fileDrop.selectedFile", {
                name: value.name,
                size: formatFileSize(value.size),
              })}
            </span>
          </div>
          <IconButton
            icon={<Trash2Icon className="size-4" />}
            label={t("common.fileDrop.removeFile")}
            size="icon-sm"
            variant="ghost"
            onClick={() => {
              setLocalError(null)
              onFileSelect(null)
            }}
          />
        </div>
      ) : null}

      {localError && !externalError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium text-destructive-text"
        >
          <AlertCircleIcon
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0"
          />
          <span>{localError}</span>
        </p>
      ) : null}
    </div>
  )
}
