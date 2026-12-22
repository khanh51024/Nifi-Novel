import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import { HomeSectionSkeleton } from "@/features/catalog/catalog-skeletons"
import {
  CommentsSectionLoader,
  CommentsSectionSkeleton,
} from "@/features/comments/comments-section-loader"
import { MatureGate } from "@/features/novel/mature-gate"
import { NovelActions } from "@/features/novel/novel-actions"
import { NovelGoneState } from "@/features/novel/novel-gone-state"
import { NovelHeader } from "@/features/novel/novel-header"
import { NovelJsonLd } from "@/features/novel/novel-json-ld"
import {
  NovelActionsSkeleton,
  NovelPageSkeleton,
} from "@/features/novel/novel-skeletons"
import { RecordView } from "@/features/novel/record-view"
import { SimilarNovels } from "@/features/novel/similar-novels"
import { TocSection } from "@/features/novel/toc-section"
import {
  RatingsSectionLoader,
  RatingsSectionSkeleton,
} from "@/features/ratings/ratings-section-loader"
import type { NovelDetail, TocItem, TocRange } from "@/lib/contracts/catalog"
import { PLACEHOLDER_SLUG, withStaticParamsFallback } from "@/lib/utils/static-params"
import { getActor } from "@/server/auth/get-actor"
import {
  getNovel,
  getToc,
  requiresMatureAccess,
  searchNovels,
} from "@/server/services/catalog"
import {
  getNovelProgress,
  getSettings,
  isFavorite,
} from "@/server/services/library"

export async function generateStaticParams() {
  const { items } = await searchNovels({
    sort: "trending",
    limit: 20,
    viOnly: false,
  })
  return withStaticParamsFallback(
    items.map((novel) => ({ slug: novel.slug })),
    { slug: PLACEHOLDER_SLUG }
  )
}

export async function generateMetadata({
  params,
}: PageProps<"/truyen/[slug]">): Promise<Metadata> {
  const { slug } = await params
  const result = await getNovel(slug)

  if (result.kind === "redirect") {
    permanentRedirect(`/truyen/${result.slug}`)
  }

  if (result.kind === "gone") {
    return {
      title: t("novel.metaGoneTitle"),
      description: t("novel.metaGoneDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  if (result.kind === "not_found") {
    // Truyện 18+ người xem chưa được phép cũng rơi vào đây: noindex như 404.
    return {
      title: t("novel.metaNotFoundTitle"),
      description: t("novel.metaNotFoundDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  const { novel } = result
  if (novel.isMature) {
    return {
      title: t("novel.metaMatureTitle"),
      description: t("novel.metaMatureDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  const description =
    novel.description ?? t("catalog.genreDefaultDesc", { name: novel.title })
  const ogImages =
    novel.coverUrl && /^https?:\/\//i.test(novel.coverUrl)
      ? [novel.coverUrl]
      : undefined

  return {
    title: novel.title,
    description,
    alternates: {
      canonical: `/truyen/${novel.slug}`,
    },
    openGraph: {
      title: `${novel.title} | ${t("app.name")}`,
      description,
      type: "book",
      images: ogImages,
    },
    twitter: {
      card: ogImages ? "summary_large_image" : "summary",
      title: `${novel.title} | ${t("app.name")}`,
      description,
      images: ogImages,
    },
  }
}

async function NovelPersonalActions({
  novelId,
  novelSlug,
  novelTitle,
  firstChapter,
  latestChapter,
  initialFavoriteCount,
}: {
  novelId: string
  novelSlug: string
  novelTitle: string
  firstChapter: TocItem | null
  latestChapter: TocItem | null
  initialFavoriteCount: number
}) {
  const actor = await getActor()
  if (!actor) {
    return (
      <NovelActions
        novelId={novelId}
        novelSlug={novelSlug}
        novelTitle={novelTitle}
        firstChapter={firstChapter}
        latestChapter={latestChapter}
        initialFavoriteCount={initialFavoriteCount}
        initialFavorited={false}
        isAuthenticated={false}
        serverHistoryChapterNumber={null}
      />
    )
  }

  const [favorited, historyMatch] = await Promise.all([
    isFavorite(actor, novelId),
    getNovelProgress(actor, novelId),
  ])

  return (
    <NovelActions
      novelId={novelId}
      novelSlug={novelSlug}
      novelTitle={novelTitle}
      firstChapter={firstChapter}
      latestChapter={latestChapter}
      initialFavoriteCount={initialFavoriteCount}
      initialFavorited={favorited}
      isAuthenticated
      serverHistoryChapterNumber={historyMatch?.chapter?.number ?? null}
    />
  )
}

function getSiteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  return raw.endsWith("/") ? raw.slice(0, -1) : raw
}

function NovelPublicView({
  novel,
  initialToc,
}: {
  novel: NovelDetail
  initialToc: TocRange
}) {
  const canonicalUrl = `${getSiteOrigin()}/truyen/${novel.slug}`

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8">
      {!novel.isMature ? (
        <NovelJsonLd novel={novel} canonicalUrl={canonicalUrl} />
      ) : null}

      <RecordView novelId={novel.id} />

      <NovelHeader
        novel={novel}
        actionsSlot={
          <Suspense fallback={<NovelActionsSkeleton />}>
            <NovelPersonalActions
              novelId={novel.id}
              novelSlug={novel.slug}
              novelTitle={novel.title}
              firstChapter={novel.firstChapter}
              latestChapter={novel.latestChapter}
              initialFavoriteCount={novel.favoriteCount}
            />
          </Suspense>
        }
      />

      <TocSection
        novelId={novel.id}
        novelSlug={novel.slug}
        initialToc={initialToc}
      />

      <Suspense fallback={<RatingsSectionSkeleton />}>
        <RatingsSectionLoader
          novelSlug={novel.slug}
          novelUploaderId={novel.uploader?.id ?? null}
          ratingAvg={novel.ratingAvg}
          ratingCount={novel.ratingCount}
          returnTo={`/truyen/${novel.slug}`}
        />
      </Suspense>

      <Suspense fallback={<CommentsSectionSkeleton />}>
        <CommentsSectionLoader
          novelId={novel.id}
          returnTo={`/truyen/${novel.slug}`}
        />
      </Suspense>

      <Suspense fallback={<HomeSectionSkeleton count={3} />}>
        <SimilarNovels slug={novel.slug} includeMature={novel.isMature} />
      </Suspense>
    </div>
  )
}

async function MatureCheckedNovelPage({ novel }: { novel: NovelDetail }) {
  // getNovel chỉ trả truyện 18+ khi phiên đã bật showMature; kiểm tra lại ở đây để phòng thủ nhiều lớp.
  const actor = await getActor()
  if (!actor) {
    return <MatureGate isAuthenticated={false} novelSlug={novel.slug} />
  }

  const settings = await getSettings(actor)
  if (!settings.showMature) {
    return <MatureGate isAuthenticated novelSlug={novel.slug} />
  }

  const toc = (await getToc(novel.slug, 1, 100)) ?? {
    items: [],
    total: 0,
    from: 1,
    to: 100,
  }

  return <NovelPublicView novel={novel} initialToc={toc} />
}

async function NovelRouteContent({
  params,
}: {
  params: PageProps<"/truyen/[slug]">["params"]
}) {
  const { slug } = await params
  const result = await getNovel(slug)

  if (result.kind === "redirect") {
    permanentRedirect(`/truyen/${result.slug}`)
  }

  if (result.kind === "gone") {
    return <NovelGoneState />
  }

  if (result.kind === "not_found") {
    // Truyện 18+ bị ẩn với người xem này → cổng xác nhận tuổi thay vì 404.
    if (await requiresMatureAccess(slug)) {
      const actor = await getActor()
      return <MatureGate isAuthenticated={actor !== null} novelSlug={slug} />
    }
    notFound()
  }

  const { novel } = result

  if (novel.isMature) {
    return <MatureCheckedNovelPage novel={novel} />
  }

  const initialToc = (await getToc(novel.slug, 1, 100)) ?? {
    items: [],
    total: 0,
    from: 1,
    to: 100,
  }

  return <NovelPublicView novel={novel} initialToc={initialToc} />
}

export default function NovelPage({
  params,
}: PageProps<"/truyen/[slug]">) {
  return (
    <Suspense fallback={<NovelPageSkeleton />}>
      <NovelRouteContent params={params} />
    </Suspense>
  )
}
