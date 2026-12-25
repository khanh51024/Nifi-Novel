"use client"

import "@/components/i18n/register-translationProfile"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  ExternalLinkIcon,
  LanguagesIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { notify } from "@/components/common/notify"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { parseLibraryProblem } from "@/features/library/library-api"
import type { TranslationProfile } from "@/lib/contracts/translation-profile"

const TranslationProfileDialog = dynamic(
  () =>
    import("@/features/reader/translation-profile-dialog").then(
      (mod) => mod.TranslationProfileDialog
    ),
  { ssr: false }
)

export interface TranslationProfileListItem {
  novelId: string
  context: string
  enabled: boolean
  useSharedGlossary: boolean
  version: number
  termCount: number
  novel: {
    id: string
    slug: string
    title: string
    sourceLang: "en" | "zh" | "vi"
  } | null
}

export interface TranslationProfilesListProps {
  initialItems: TranslationProfileListItem[]
}

export function TranslationProfilesList({
  initialItems,
}: TranslationProfilesListProps) {
  const [items, setItems] =
    React.useState<TranslationProfileListItem[]>(initialItems)
  const [editingItem, setEditingItem] =
    React.useState<TranslationProfileListItem | null>(null)
  const [dialogMounted, setDialogMounted] = React.useState(false)
  const [deletingItem, setDeletingItem] =
    React.useState<TranslationProfileListItem | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const editTriggerRef = React.useRef<HTMLElement | null>(null)

  const handleOpenEdit = (
    item: TranslationProfileListItem,
    trigger: HTMLElement | null
  ) => {
    editTriggerRef.current = trigger
    React.startTransition(() => {
      setDialogMounted(true)
      setEditingItem(item)
    })
  }

  const handleProfileSaved = (saved: TranslationProfile) => {
    setItems((prev) =>
      prev.map((item) =>
        item.novelId === saved.novelId
          ? {
              ...item,
              context: saved.context,
              enabled: saved.enabled,
              useSharedGlossary: saved.useSharedGlossary,
              version: saved.version,
              termCount: saved.terms.length,
            }
          : item
      )
    )
  }

  const handleProfileDeleted = (novelId: string) => {
    setItems((prev) => prev.filter((item) => item.novelId !== novelId))
  }

  const handleConfirmDelete = async () => {
    if (!deletingItem || deleting) return
    const targetNovelId = deletingItem.novelId
    const snapshot = items

    setDeleting(true)
    setItems((prev) => prev.filter((item) => item.novelId !== targetNovelId))

    try {
      const response = await fetch(
        `/api/v1/me/translation-profiles/${encodeURIComponent(targetNovelId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )

      if (!response.ok && response.status !== 404) {
        setItems(snapshot)
        notify.fromProblem(
          await parseLibraryProblem(
            response,
            t("translationProfile.dialog.errorFallback")
          )
        )
        return
      }

      notify.success(t("translationProfile.dialog.deleteSuccessToast"))
      setDeletingItem(null)
    } catch {
      setItems(snapshot)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("translationProfile.me.title")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {t("translationProfile.me.description")}
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<LanguagesIcon className="size-5" />}
          title={t("translationProfile.me.emptyTitle")}
          description={t("translationProfile.me.emptyDesc")}
          action={
            <Button asChild variant="primary">
              <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const displayTitle =
              item.novel?.title ?? t("translationProfile.me.removedNovelTitle")

            return (
              <Card key={item.novelId}>
                <CardHeader className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <CardTitle className="font-heading text-lg font-semibold">
                      {item.novel ? (
                        <Link
                          href={`/truyen/${item.novel.slug}`}
                          prefetch={false}
                          className="underline-offset-4 hover:text-primary hover:underline"
                        >
                          {item.novel.title}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">
                          {displayTitle}
                        </span>
                      )}
                    </CardTitle>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={item.enabled ? "default" : "secondary"}>
                        {item.enabled
                          ? t("translationProfile.me.enabledBadge")
                          : t("translationProfile.me.disabledBadge")}
                      </Badge>

                      <Badge variant="outline">
                        {item.useSharedGlossary
                          ? t("translationProfile.me.sharedGlossaryOn")
                          : t("translationProfile.me.sharedGlossaryOff")}
                      </Badge>

                      <Badge variant="secondary" className="tabular-nums">
                        {t("translationProfile.me.termsCountBadge", {
                          count: formatNumber(item.termCount),
                        })}
                      </Badge>

                      {item.novel ? (
                        <Badge variant="outline">
                          {t(`catalog.langShort.${item.novel.sourceLang}`)}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.novel ? (
                      <Button asChild variant="outline" size="sm">
                        <Link
                          href={`/truyen/${item.novel.slug}`}
                          prefetch={false}
                        >
                          <ExternalLinkIcon
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{t("translationProfile.me.openNovelButton")}</span>
                        </Link>
                      </Button>
                    ) : null}

                    {item.novel ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={(event) =>
                          handleOpenEdit(item, event.currentTarget)
                        }
                      >
                        <PencilIcon aria-hidden="true" className="size-3.5" />
                        <span>{t("translationProfile.me.editButton")}</span>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDeletingItem(item)}
                    >
                      <Trash2Icon aria-hidden="true" className="size-3.5" />
                      <span>{t("translationProfile.me.deleteButton")}</span>
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="pt-3">
                  {item.context.trim().length > 0 ? (
                    <p className="line-clamp-3 whitespace-pre-wrap text-sm text-foreground">
                      {item.context}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("translationProfile.me.contextEmpty")}
                    </p>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {dialogMounted && editingItem ? (
        <TranslationProfileDialog
          open={editingItem !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setEditingItem(null)
          }}
          novelId={editingItem.novelId}
          novelTitle={
            editingItem.novel?.title ??
            t("translationProfile.me.removedNovelTitle")
          }
          onProfileSaved={handleProfileSaved}
          onProfileDeleted={handleProfileDeleted}
          returnFocusToRef={editTriggerRef}
        />
      ) : null}

      <ConfirmDialog
        open={deletingItem !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleting) setDeletingItem(null)
        }}
        destructive
        title={t("translationProfile.dialog.deleteConfirmTitle")}
        description={t("translationProfile.dialog.deleteConfirmDesc", {
          novel:
            deletingItem?.novel?.title ??
            t("translationProfile.me.removedNovelTitle"),
        })}
        confirmLabel={t("translationProfile.dialog.deleteConfirmButton")}
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
