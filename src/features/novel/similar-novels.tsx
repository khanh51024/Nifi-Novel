import { t } from "@/components/i18n/t"
import { NovelRail } from "@/features/catalog/novel-rail"
import { getSimilar, listGenres } from "@/server/services/catalog"

export async function SimilarNovels({
  slug,
  includeMature = false,
}: {
  slug: string
  /** Chỉ bật khi trang đang hiển thị truyện 18+ (người xem đã được phép). */
  includeMature?: boolean
}) {
  const [similar, genres] = await Promise.all([
    getSimilar(slug, 6, includeMature ? { includeMature: true } : undefined),
    listGenres(),
  ])

  if (similar.length === 0) return null

  const genreNames = Object.fromEntries(
    genres.map((genre) => [genre.slug, genre.name])
  )

  return (
    <NovelRail
      id="novel-similar"
      title={t("novel.similarTitle")}
      novels={similar}
      genreNames={genreNames}
      cardVariant="compact"
    />
  )
}
