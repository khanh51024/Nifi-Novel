"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { LanguagesIcon, LogInIcon, RefreshCwIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"

const ConfirmDialog = dynamic(
  () =>
    import("@/components/common/confirm-dialog").then(
      (mod) => mod.ConfirmDialog
    ),
  { ssr: false }
)

export interface TranslateButtonProps {
  mode: "start" | "continue" | "retranslate" | "guest"
  novelSlug: string
  chapterNumber: number
  loading?: boolean
  disabled?: boolean
  onStart?: () => void
  onConfirmRetranslate?: () => void
}

/**
 * Action button for starting/continuing AI translation, inviting guests to sign in,
 * or re-translating (with confirmation) for novel owners, moderators, and admins.
 */
export function TranslateButton({
  mode,
  novelSlug,
  chapterNumber,
  loading = false,
  disabled = false,
  onStart,
  onConfirmRetranslate,
}: TranslateButtonProps) {
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [confirmMounted, setConfirmMounted] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)

  if (mode === "guest") {
    const signInHref = `/dang-nhap?next=${encodeURIComponent(
      `/truyen/${novelSlug}/chuong-${chapterNumber}`
    )}`
    return (
      <Button asChild size="sm" variant="primary">
        <Link href={signInHref} prefetch={false}>
          <LogInIcon aria-hidden="true" className="size-4" />
          <span>{t("reader.translate.guestSignInAction")}</span>
        </Link>
      </Button>
    )
  }

  if (mode === "retranslate") {
    return (
      <>
        <Button
          ref={triggerRef}
          type="button"
          size="sm"
          variant="outline"
          loading={loading}
          disabled={disabled}
          onClick={() => {
            React.startTransition(() => {
              setConfirmMounted(true)
              setConfirmOpen(true)
            })
          }}
          className="border-[var(--reader-border)] bg-transparent text-current hover:bg-current/10"
        >
          <RefreshCwIcon aria-hidden="true" className="size-3.5" />
          <span>{t("reader.translate.retranslateAction")}</span>
        </Button>

        {confirmMounted ? (
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={t("reader.translate.retranslateConfirmTitle")}
            description={t("reader.translate.retranslateConfirmDesc")}
            confirmLabel={t("reader.translate.retranslateConfirmButton")}
            loading={loading}
            returnFocusToRef={triggerRef}
            onConfirm={() => {
              setConfirmOpen(false)
              onConfirmRetranslate?.()
            }}
          />
        ) : null}
      </>
    )
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="primary"
      loading={loading}
      disabled={disabled}
      onClick={onStart}
    >
      <LanguagesIcon aria-hidden="true" className="size-4" />
      <span>
        {mode === "continue"
          ? t("reader.translate.continueAction")
          : t("reader.translate.startAction")}
      </span>
    </Button>
  )
}
