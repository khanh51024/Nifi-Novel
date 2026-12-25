"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { UserIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { isReaderChapterPath } from "@/components/layout/reader-route"
import { Button } from "@/components/ui/button"
import { accountPaths } from "@/lib/contracts/account"

export function HeaderSignInLink() {
  const pathname = usePathname()
  const disablePrefetch = isReaderChapterPath(pathname)

  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className="hidden min-w-28 sm:inline-flex"
    >
      <Link
        href={accountPaths.signIn}
        prefetch={disablePrefetch ? false : undefined}
      >
        <UserIcon aria-hidden="true" className="size-4" />
        <span>{t("common.actions.signIn")}</span>
      </Link>
    </Button>
  )
}
