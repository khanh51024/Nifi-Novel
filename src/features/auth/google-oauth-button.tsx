"use client"

import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { buildGoogleOAuthHref } from "@/features/auth/api"

export interface GoogleOAuthButtonProps {
  nextPath?: string | null
  disabled?: boolean
}

export function GoogleOAuthButton({
  nextPath,
  disabled = false,
}: GoogleOAuthButtonProps) {
  const href = buildGoogleOAuthHref(nextPath)

  return (
    <Button
      asChild
      variant="outline"
      size="lg"
      className="w-full"
      aria-disabled={disabled || undefined}
    >
      <a
        href={href}
        onClick={(event) => {
          if (disabled) {
            event.preventDefault()
          }
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4 shrink-0"
        >
          <path
            fill="currentColor"
            d="M21.35 11.1h-9.17v2.96h5.27c-.45 2.38-2.55 4.08-5.27 4.08a5.64 5.64 0 1 1 3.74-9.85l2.23-2.23A8.8 8.8 0 1 0 12.18 21c5.08 0 8.95-3.57 8.95-8.6 0-.58-.06-.92-.14-1.3h.36Z"
          />
        </svg>
        <span>{t("auth.common.continueWithGoogle")}</span>
      </a>
    </Button>
  )
}
