import type { NovelDetail } from "@/lib/contracts/catalog"

export interface NovelJsonLdProps {
  novel: NovelDetail
  canonicalUrl: string
}

export function NovelJsonLd({ novel, canonicalUrl }: NovelJsonLdProps) {
  const imageUrl =
    novel.coverUrl && /^https?:\/\//i.test(novel.coverUrl)
      ? novel.coverUrl
      : undefined

  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: novel.title,
    url: canonicalUrl,
    inLanguage: novel.sourceLang,
    dateModified: novel.updatedAt,
  }

  if (novel.titleOriginal) {
    payload.alternateName = novel.titleOriginal
  }
  if (novel.description) {
    payload.description = novel.description
  }
  if (novel.genres.length > 0) {
    payload.genre = novel.genres.map((genre) => genre.name)
  }
  if (novel.authorName) {
    payload.author = {
      "@type": "Person",
      name: novel.authorName,
    }
  }
  if (imageUrl) {
    payload.image = imageUrl
  }
  if (novel.publishedAt) {
    payload.datePublished = novel.publishedAt
  }
  if (novel.ratingAvg !== null && novel.ratingCount > 0) {
    payload.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(novel.ratingAvg.toFixed(2)),
      ratingCount: novel.ratingCount,
      bestRating: 5,
      worstRating: 1,
    }
  }

  const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c")

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJson }}
    />
  )
}
