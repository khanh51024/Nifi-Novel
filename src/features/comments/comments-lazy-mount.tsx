"use client"

import * as React from "react"
import { MessageSquareIcon } from "lucide-react"

import { CommentSkeleton } from "@/components/common/skeletons"
import { t } from "@/components/i18n/t"
import { Skeleton } from "@/components/ui/skeleton"

function CommentsPlaceholder({
  chapterId,
  headingId,
  animated = true,
}: {
  chapterId: string | null
  headingId: string
  animated?: boolean
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquareIcon
            aria-hidden="true"
            className="size-5 text-primary"
          />
          <h2
            id={headingId}
            className="font-heading text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            {chapterId
              ? t("comments.chapterHeading")
              : t("comments.novelHeading")}
          </h2>
        </div>

        <Skeleton
          aria-hidden="true"
          animated={animated}
          className="h-8 w-36 rounded-lg"
        />
      </div>

      <Skeleton
        aria-hidden="true"
        animated={animated}
        className="h-28 w-full rounded-xl"
      />

      <div aria-hidden="true" className="space-y-3">
        <CommentSkeleton animated={animated} />
        <CommentSkeleton animated={animated} />
        <CommentSkeleton animated={animated} />
      </div>
    </>
  )
}

// React.lazy, not next/dynamic: with `ssr: false` the latter adds its own empty
// fallback, which would collapse the section while the bundle downloads.
const LazyCommentsSection = React.lazy(() =>
  import("@/features/comments/comments-section").then((mod) => ({
    default: mod.CommentsSection,
  }))
)

export interface CommentsLazyMountProps {
  novelId: string
  chapterId?: string | null
  isAuthenticated: boolean
  returnTo: string
}

/**
 * Defers downloading the CommentsSection client bundle until the comments region
 * approaches the viewport or the URL contains a `#comment` hash target.
 * Tab navigation also triggers it: the placeholder has nothing focusable, so
 * keyboard users would otherwise skip the whole section.
 * The section element stays the same node when its content is swapped, so scrolling
 * or jumping to `#comments-section` never loses its target.
 */
export function CommentsLazyMount({
  novelId,
  chapterId = null,
  isAuthenticated,
  returnTo,
}: CommentsLazyMountProps) {
  const headingId = React.useId()
  const sectionRef = React.useRef<HTMLElement>(null)
  const [shouldMount, setShouldMount] = React.useState(false)

  React.useEffect(() => {
    if (shouldMount) return

    const triggerMount = () => {
      React.startTransition(() => {
        setShouldMount(true)
      })
    }

    const hasCommentHash = () => window.location.hash.startsWith("#comment")
    if (hasCommentHash() || typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(triggerMount, 0)
      return () => window.clearTimeout(timer)
    }

    const element = sectionRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          triggerMount()
        }
      },
      {
        rootMargin: chapterId ? "0px" : "400px 0px",
        threshold: chapterId ? 0.05 : 0,
      }
    )
    observer.observe(element)

    const handleHashChange = () => {
      if (hasCommentHash()) {
        observer.disconnect()
        triggerMount()
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        observer.disconnect()
        triggerMount()
      }
    }
    window.addEventListener("hashchange", handleHashChange)
    window.addEventListener("keydown", handleKeyDown)

    return () => {
      observer.disconnect()
      window.removeEventListener("hashchange", handleHashChange)
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [chapterId, shouldMount])

  const idlePlaceholder = (
    <CommentsPlaceholder
      chapterId={chapterId}
      headingId={headingId}
      animated={false}
    />
  )
  const loadingPlaceholder = (
    <CommentsPlaceholder
      chapterId={chapterId}
      headingId={headingId}
      animated
    />
  )

  return (
    <section
      id="comments-section"
      ref={sectionRef}
      aria-labelledby={headingId}
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
      <React.Suspense fallback={loadingPlaceholder}>
        {shouldMount ? (
          <LazyCommentsSection
            novelId={novelId}
            chapterId={chapterId}
            isAuthenticated={isAuthenticated}
            returnTo={returnTo}
            headingId={headingId}
          />
        ) : (
          idlePlaceholder
        )}
      </React.Suspense>
    </section>
  )
}
