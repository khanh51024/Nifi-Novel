import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"

import { t } from "@/components/i18n/t"
import {
  CommentsSectionLoader,
  CommentsSectionSkeleton,
} from "@/features/comments/comments-section-loader"
import { MatureGate } from "@/features/novel/mature-gate"
import { NovelGoneState } from "@/features/novel/novel-gone-state"
import {
  ChapterContent,
  formatChapterHeading,
} from "@/features/reader/chapter-content"
import { ReaderPersonalSync } from "@/features/reader/reader-personal-sync"
import { ReaderShell } from "@/features/reader/reader-shell"
import { ReaderPageSkeleton } from "@/features/reader/reader-skeleton"
import { ChapterReportProvider } from "@/features/reports/chapter-report-context"
import { chapterNumberSchema, type ChapterPayload } from "@/lib/contracts/catalog"
import { PLACEHOLDER_SLUG, withStaticParamsFallback } from "@/lib/utils/static-params"
import { getActor } from "@/server/auth/get-actor"
import {
  getChapter,
  getNovel,
  requiresMatureAccess,
  searchNovels,
} from "@/server/services/catalog"
import { getSettings } from "@/server/services/library"

const CHAPTER_PARAM_RE = /^chuong-([1-9]\d*)$/

function parseChapterNumber(raw: string): number | null {
  const match = CHAPTER_PARAM_RE.exec(raw)
  if (!match) return null
  const parsed = chapterNumberSchema.safeParse(Number(match[1]))
  return parsed.success ? parsed.data : null
}

export async function generateStaticParams() {
  const { items } = await searchNovels({
    sort: "trending",
    limit: 20,
    viOnly: false,
  })
  return withStaticParamsFallback(
    items
      .filter((novel) => novel.chapterCount > 0)
      .map((novel) => ({ slug: novel.slug, chapter: "chuong-1" })),
    { slug: PLACEHOLDER_SLUG, chapter: "chuong-1" }
  )
}

export async function generateMetadata({
  params,
}: PageProps<"/truyen/[slug]/[chapter]">): Promise<Metadata> {
  const { slug, chapter: rawChapter } = await params
  const chapterNumber = parseChapterNumber(rawChapter)

  if (!chapterNumber) {
    return {
      title: t("reader.metaNotFoundTitle"),
      description: t("reader.metaNotFoundDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  const payload = await getChapter(slug, chapterNumber)
  if (!payload) {
    const novelResult = await getNovel(slug)
    if (novelResult.kind === "redirect") {
      permanentRedirect(`/truyen/${novelResult.slug}/chuong-${chapterNumber}`)
    }
    // Truyện 18+ người xem chưa được phép cũng rơi vào đây: noindex như 404.
    return {
      title:
        novelResult.kind === "gone"
          ? t("novel.metaGoneTitle")
          : t("reader.metaNotFoundTitle"),
      description:
        novelResult.kind === "gone"
          ? t("novel.metaGoneDesc")
          : t("reader.metaNotFoundDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  if (payload.novel.isMature) {
    return {
      title: t("reader.metaMatureTitle"),
      description: t("reader.metaMatureDesc"),
      robots: {
        index: false,
        follow: false,
      },
    }
  }

  const chapterTitle =
    payload.translation?.title?.trim()
      ? formatChapterHeading({
          number: payload.chapter.number,
          label: payload.chapter.label,
          title: payload.translation.title,
        })
      : formatChapterHeading(payload.chapter)

  return {
    title: t("reader.metaChapterTitle", {
      chapter: chapterTitle,
      novel: payload.novel.title,
    }),
    alternates: {
      canonical: `/truyen/${payload.novel.slug}/chuong-${payload.chapter.number}`,
    },
    // Bản dịch AI chưa hiệu đính: không lập chỉ mục, vẫn cho đi theo liên kết.
    ...(payload.isIndexable ? {} : { robots: { index: false, follow: true } }),
  }
}

function ReaderPublicView({ payload }: { payload: ChapterPayload }) {
  const hasTranslation =
    payload.novel.sourceLang !== "vi" && payload.translation !== null
  const chapterHeading =
    payload.translation?.title?.trim()
      ? formatChapterHeading({
          number: payload.chapter.number,
          label: payload.chapter.label,
          title: payload.translation.title,
        })
      : formatChapterHeading(payload.chapter)

  const returnTo = `/truyen/${payload.novel.slug}/chuong-${payload.chapter.number}`

  return (
    <>
      <Suspense fallback={null}>
        <ReaderPersonalSync
          novelId={payload.novel.id}
          novelSlug={payload.novel.slug}
          chapterId={payload.chapter.id}
        />
      </Suspense>

      <ChapterReportProvider
        chapterId={payload.chapter.id}
        chapterLabel={chapterHeading}
        returnTo={returnTo}
      >
        <ReaderShell
          key={payload.chapter.id}
          novel={payload.novel}
          chapter={{
            id: payload.chapter.id,
            number: payload.chapter.number,
            title: payload.chapter.title,
            label: payload.chapter.label,
            paragraphCount: payload.chapter.paragraphs.length,
            paragraphs: payload.chapter.paragraphs,
          }}
          chapterHeading={chapterHeading}
          hasTranslation={hasTranslation}
          initialTranslation={payload.translation}
          prevNumber={payload.prevNumber}
          nextNumber={payload.nextNumber}
        >
          <ChapterContent payload={payload} />
        </ReaderShell>
      </ChapterReportProvider>

      <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-24 sm:px-6">
        <Suspense fallback={<CommentsSectionSkeleton />}>
          <CommentsSectionLoader
            novelId={payload.novel.id}
            chapterId={payload.chapter.id}
            returnTo={returnTo}
          />
        </Suspense>
      </div>
    </>
  )
}

async function MatureCheckedChapterPage({
  payload,
}: {
  payload: ChapterPayload
}) {
  // getChapter chỉ trả chương truyện 18+ khi phiên đã bật showMature; kiểm tra lại để phòng thủ nhiều lớp.
  const actor = await getActor()
  const returnTo = `/truyen/${payload.novel.slug}/chuong-${payload.chapter.number}`

  if (!actor) {
    return (
      <MatureGate
        isAuthenticated={false}
        novelSlug={payload.novel.slug}
        returnTo={returnTo}
      />
    )
  }

  const settings = await getSettings(actor)
  if (!settings.showMature) {
    return (
      <MatureGate
        isAuthenticated
        novelSlug={payload.novel.slug}
        returnTo={returnTo}
      />
    )
  }

  return <ReaderPublicView payload={payload} />
}

async function ChapterRouteContent({
  params,
}: {
  params: PageProps<"/truyen/[slug]/[chapter]">["params"]
}) {
  const { slug, chapter: rawChapter } = await params
  const chapterNumber = parseChapterNumber(rawChapter)
  if (!chapterNumber) {
    notFound()
  }

  const payload = await getChapter(slug, chapterNumber)
  if (!payload) {
    const novelResult = await getNovel(slug)
    if (novelResult.kind === "redirect") {
      permanentRedirect(`/truyen/${novelResult.slug}/chuong-${chapterNumber}`)
    }
    if (novelResult.kind === "gone") {
      return <NovelGoneState />
    }
    // Truyện 18+ bị ẩn với người xem này → cổng xác nhận tuổi thay vì 404.
    if (await requiresMatureAccess(slug)) {
      const actor = await getActor()
      return (
        <MatureGate
          isAuthenticated={actor !== null}
          novelSlug={slug}
          returnTo={`/truyen/${slug}/chuong-${chapterNumber}`}
        />
      )
    }
    notFound()
  }

  if (payload.novel.isMature) {
    return <MatureCheckedChapterPage payload={payload} />
  }

  return <ReaderPublicView payload={payload} />
}

export default function ChapterPage({
  params,
}: PageProps<"/truyen/[slug]/[chapter]">) {
  return (
    <Suspense fallback={<ReaderPageSkeleton />}>
      <ChapterRouteContent params={params} />
    </Suspense>
  )
}
