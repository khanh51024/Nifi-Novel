"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ImageIcon, LockIcon } from "lucide-react"

import { FileDrop } from "@/components/common/file-drop"
import { InlineAlert } from "@/components/common/inline-alert"
import { notify } from "@/components/common/notify"
import { ProgressBar } from "@/components/common/progress-bar"
import { t } from "@/components/i18n/t"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  COVER_MAX_BYTES,
  COVER_MIME,
  type CoverUploadResult,
} from "@/lib/contracts/studio"

import {
  StudioNovelsApiError,
  studioNovelsQueryKeys,
  uploadStudioNovelCover,
} from "./studio-novels-api"

const ACCEPT_STRING = COVER_MIME.join(",")
const ALLOWED_MIME_SET = new Set<string>(COVER_MIME)

export interface CoverUploaderProps {
  novelId: string | null
  novelTitle: string
  currentPreviewUrl: string | null
  isPublicNovel?: boolean
  disabled?: boolean
  externalError?: string
  onUploaded?: (result: CoverUploadResult) => void
}

export function CoverUploader({
  novelId,
  novelTitle,
  currentPreviewUrl,
  isPublicNovel = false,
  disabled = false,
  externalError,
  onUploaded,
}: CoverUploaderProps) {
  const queryClient = useQueryClient()
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [localPreviewUrl, setLocalPreviewUrl] = React.useState<string | null>(
    null
  )
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = React.useState<
    string | null
  >(null)
  const [uploadProgress, setUploadProgress] = React.useState<number>(0)
  const [uploadError, setUploadError] = React.useState<string | undefined>(
    undefined
  )
  const [brokenPreviewSrc, setBrokenPreviewSrc] = React.useState<string | null>(
    null
  )

  React.useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl)
      }
    }
  }, [localPreviewUrl])

  const displayPreview =
    uploadedPreviewUrl ?? localPreviewUrl ?? currentPreviewUrl
  const imgBroken = Boolean(displayPreview && brokenPreviewSrc === displayPreview)

  const uploadMutation = useMutation({
    mutationFn: (file: File) => {
      if (!novelId) {
        return Promise.reject(new Error("Missing novelId"))
      }
      setUploadProgress(10)
      return uploadStudioNovelCover(novelId, file, (pct) => {
        setUploadProgress(pct)
      })
    },
    onSuccess: async (result) => {
      setUploadedPreviewUrl(result.previewUrl)
      setSelectedFile(null)
      setUploadError(undefined)
      setUploadProgress(100)
      notify.success(
        isPublicNovel
          ? t("studio.novels.cover.uploadRevisionSuccess")
          : t("studio.novels.cover.uploadSuccess")
      )
      if (novelId) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: studioNovelsQueryKeys.detail(novelId),
          }),
          queryClient.invalidateQueries({
            queryKey: studioNovelsQueryKeys.all,
          }),
        ])
      }
      onUploaded?.(result)
    },
    onError: (err) => {
      setUploadProgress(0)
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl)
        setLocalPreviewUrl(null)
      }
      if (err instanceof StudioNovelsApiError) {
        const msg =
          err.status === 413
            ? err.problem.detail || t("studio.novels.cover.errorServer413")
            : err.status === 400
              ? err.problem.detail || t("studio.novels.cover.errorServer400")
              : err.message
        setUploadError(msg)
        notify.error(msg, { requestId: err.problem.requestId })
      } else {
        setUploadError(t("errors.UNKNOWN"))
        notify.error(t("errors.UNKNOWN"))
      }
    },
  })

  const handleFileSelect = (file: File | null) => {
    setUploadError(undefined)
    if (!file) {
      setSelectedFile(null)
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl)
        setLocalPreviewUrl(null)
      }
      return
    }

    if (file.type && !ALLOWED_MIME_SET.has(file.type.toLowerCase())) {
      setUploadError(t("studio.novels.cover.errorInvalidType"))
      return
    }

    if (file.size > COVER_MAX_BYTES) {
      setUploadError(t("studio.novels.cover.errorTooLarge"))
      return
    }

    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl)
    }
    const objectUrl = URL.createObjectURL(file)
    setLocalPreviewUrl(objectUrl)
    setSelectedFile(file)
    uploadMutation.mutate(file)
  }

  const combinedError = uploadError ?? externalError

  return (
    <Card id="novel-cover-section" tabIndex={-1}>
      <CardHeader className="space-y-1">
        <CardTitle className="text-base">
          {t("studio.novels.editor.sections.cover")}
        </CardTitle>
        <CardDescription>{t("studio.novels.cover.hint")}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="mx-auto w-40 sm:w-44">
          <div className="aspect-[2/3] w-full overflow-hidden rounded-lg border border-border bg-muted">
            {displayPreview && !imgBroken ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={displayPreview}
                alt={t("studio.novels.cover.previewAlt", {
                  title: novelTitle || t("studio.novels.editor.createHeading"),
                })}
                onError={() => setBrokenPreviewSrc(displayPreview)}
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-muted-foreground">
                <ImageIcon aria-hidden="true" className="size-6 opacity-70" />
                <span>{t("studio.novels.cover.placeholder")}</span>
              </div>
            )}
          </div>
        </div>

        {!novelId ? (
          <InlineAlert
            variant="info"
            title={t("studio.novels.cover.lockedTitle")}
            description={
              <span className="inline-flex items-center gap-1.5">
                <LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t("studio.novels.cover.lockedDesc")}</span>
              </span>
            }
          />
        ) : disabled ? (
          <InlineAlert
            variant="info"
            description={t("studio.novels.editor.pendingAlertDesc")}
          />
        ) : (
          <div className="space-y-3">
            <label htmlFor="novel-cover-input" className="sr-only">
              {t("studio.novels.editor.sections.cover")}
            </label>
            <FileDrop
              id="novel-cover-input"
              accept={ACCEPT_STRING}
              acceptLabel="JPEG, PNG, WebP"
              maxSize={COVER_MAX_BYTES}
              value={selectedFile}
              onFileSelect={handleFileSelect}
              disabled={uploadMutation.isPending}
              error={combinedError}
            />

            {uploadMutation.isPending ? (
              <div aria-live="polite">
                <ProgressBar
                  value={uploadProgress}
                  label={t("studio.novels.cover.uploadingLabel")}
                />
              </div>
            ) : null}

            {combinedError ? (
              <InlineAlert variant="error" description={combinedError} />
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
