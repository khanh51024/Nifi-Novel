import { Suspense } from "react"
import type { Metadata } from "next"

import { t } from "@/components/i18n/t"
import { FavoritesGrid } from "@/features/library/favorites-grid"
import { MeFavoritesSkeleton } from "@/features/library/me-skeletons"
import { requireMeActor } from "@/features/library/require-me-actor"
import { listGenres } from "@/server/services/catalog"
import { getFavorites } from "@/server/services/library"

export const metadata: Metadata = {
  title: t("library.meta.favoritesTitle"),
  robots: { index: false, follow: false },
}

async function FavoritesContent() {
  const actor = await requireMeActor("/me/yeu-thich")
  const [favorites, genres] = await Promise.all([
    getFavorites(actor),
    listGenres(),
  ])
  const genreNames = Object.fromEntries(
    genres.map((genre) => [genre.slug, genre.name])
  )

  return <FavoritesGrid initialFavorites={favorites} genreNames={genreNames} />
}

export default function MeFavoritesPage() {
  return (
    <Suspense fallback={<MeFavoritesSkeleton />}>
      <FavoritesContent />
    </Suspense>
  )
}
