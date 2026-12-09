import { t } from "@/components/i18n/t"
import { NovelRail } from "@/features/catalog/novel-rail"
import { getSimilar, listGenres } from "@/server/services/catalog"

export async function SimilarNovels({
  slug,
}: {
  slug: string
}) {
  // TODO(P2-01): truyền { includeMature } sau khi P2-01 bổ sung tham số tùy chọn cho getSimilar.
  const [similar, genres] = await Promise.all([
    getSimilar(slug, 6),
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
