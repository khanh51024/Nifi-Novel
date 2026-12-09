"use client"

import * as React from "react"
import Link from "next/link"
import { BellIcon, HeartOffIcon, SparklesIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { notify } from "@/components/common/notify"
import { t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { NovelCard } from "@/features/catalog/novel-card"
import { parseLibraryProblem } from "@/features/library/library-api"
import type { FavoriteItem } from "@/lib/contracts/library"

export interface FavoritesGridProps {
  initialFavorites: FavoriteItem[]
  genreNames: Readonly<Record<string, string>>
}

export function FavoritesGrid({
  initialFavorites,
  genreNames,
}: FavoritesGridProps) {
  const [items, setItems] = React.useState<FavoriteItem[]>(initialFavorites)
  const [pendingRemoveIds, setPendingRemoveIds] = React.useState<Set<string>>(
    () => new Set()
  )
  const [pendingNotifyIds, setPendingNotifyIds] = React.useState<Set<string>>(
    () => new Set()
  )

  const handleToggleNotify = async (target: FavoriteItem, nextValue: boolean) => {
    if (pendingNotifyIds.has(target.novelId)) return

    const snapshot = items
    setPendingNotifyIds((prev) => new Set(prev).add(target.novelId))
    setItems((prev) =>
      prev.map((item) =>
        item.novelId === target.novelId
          ? { ...item, notifyNewChapter: nextValue }
          : item
      )
    )

    try {
      const response = await fetch(
        `/api/v1/me/favorites/${encodeURIComponent(target.novelId)}`,
        {
          method: "PUT",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ notifyNewChapter: nextValue }),
        }
      )

      if (!response.ok) {
        setItems(snapshot)
        notify.fromProblem(
          await parseLibraryProblem(
            response,
            t("library.favorites.errorFallback")
          )
        )
        return
      }

      notify.success(
        nextValue
          ? t("library.favorites.notifyOnToast")
          : t("library.favorites.notifyOffToast")
      )
    } catch {
      setItems(snapshot)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setPendingNotifyIds((prev) => {
        const next = new Set(prev)
        next.delete(target.novelId)
        return next
      })
    }
  }

  const handleRemoveFavorite = async (target: FavoriteItem) => {
    if (pendingRemoveIds.has(target.novelId)) return

    const snapshot = items
    setPendingRemoveIds((prev) => new Set(prev).add(target.novelId))
    setItems((prev) => prev.filter((item) => item.novelId !== target.novelId))

    try {
      const response = await fetch(
        `/api/v1/me/favorites/${encodeURIComponent(target.novelId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      )

      if (!response.ok) {
        setItems(snapshot)
        notify.fromProblem(
          await parseLibraryProblem(
            response,
            t("library.favorites.errorFallback")
          )
        )
        return
      }

      notify.success(t("library.favorites.removedToast"))
    } catch {
      setItems(snapshot)
      notify.fromProblem({ code: "NETWORK" })
    } finally {
      setPendingRemoveIds((prev) => {
        const next = new Set(prev)
        next.delete(target.novelId)
        return next
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {t("library.favorites.title")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {t("library.favorites.description")}
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<HeartOffIcon className="size-5" />}
          title={t("library.favorites.emptyTitle")}
          description={t("library.favorites.emptyDesc")}
          action={
            <Button asChild variant="primary">
              <Link href="/tim-kiem">{t("common.actions.exploreNovels")}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((item) => {
            const switchId = `fav-notify-${item.novelId}`
            const title =
              item.novel?.title ?? t("library.favorites.removedNovelTitle")

            return (
              <li
                key={item.novelId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-3"
              >
                {item.novel ? (
                  <div className="space-y-2">
                    {item.hasUnreadChapters ? (
                      <div className="flex items-center justify-end">
                        <Badge variant="default" className="gap-1 text-[11px]">
                          <SparklesIcon aria-hidden="true" className="size-3" />
                          <span>{t("library.favorites.newChapterBadge")}</span>
                        </Badge>
                      </div>
                    ) : null}

                    <NovelCard
                      novel={item.novel}
                      genreNames={genreNames}
                      className="border-0 bg-transparent p-0 hover:bg-transparent"
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5 rounded-lg border border-dashed border-border bg-muted/40 p-3">
                    <Badge variant="secondary">
                      {t("library.favorites.removedNovelTitle")}
                    </Badge>
                    <p className="text-sm text-muted-foreground">
                      {t("library.favorites.removedNovelDesc")}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5">
                  <div className="flex items-center gap-2">
                    <Switch
                      id={switchId}
                      checked={item.notifyNewChapter}
                      disabled={pendingNotifyIds.has(item.novelId) || !item.novel}
                      aria-label={t("library.favorites.notifyAria", { title })}
                      onCheckedChange={(checked) => {
                        void handleToggleNotify(item, checked)
                      }}
                    />
                    <Label
                      htmlFor={switchId}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground sm:text-sm"
                    >
                      <BellIcon
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                      <span>{t("library.favorites.notifyLabel")}</span>
                    </Label>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={pendingRemoveIds.has(item.novelId)}
                    onClick={() => {
                      void handleRemoveFavorite(item)
                    }}
                  >
                    <HeartOffIcon aria-hidden="true" className="size-3.5" />
                    <span>{t("library.favorites.removeAction")}</span>
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
