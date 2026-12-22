"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { MessageSquareIcon } from "lucide-react"

import { CommentSkeleton } from "@/components/common/skeletons"
import { t } from "@/components/i18n/t"
import { Skeleton } from "@/components/ui/skeleton"
import type { CommentsSectionProps } from "@/features/comments/comments-section"

function CommentsShellPlaceholder({
  chapterId,
  sectionRef,
}: {
  chapterId?: string | null
  sectionRef?: React.RefObject<HTMLElement | null>
}) {
  const headingId = React.useId()

  return (
    <section
      id="comments-section"
      ref={sectionRef}
      aria-labelledby={headingId}
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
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

        <Skeleton aria-hidden="true" className="h-8 w-36 rounded-lg" />
      </div>

      <Skeleton aria-hidden="true" className="h-28 w-full rounded-xl" />

      <div aria-hidden="true" className="space-y-3">
        <CommentSkeleton />
        <CommentSkeleton />
        <CommentSkeleton />
      </div>
    </section>
  )
}

const DynamicCommentsSection = dynamic(
  () =>
    import("@/features/comments/comments-section").then(
      (mod) => mod.CommentsSection
    ),
  { ssr: false }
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
 */
export function CommentsLazyMount({
  novelId,
  chapterId = null,
  isAuthenticated,
  returnTo,
}: CommentsLazyMountProps) {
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
    window.addEventListener("hashchange", handleHashChange)

    return () => {
      observer.disconnect()
      window.removeEventListener("hashchange", handleHashChange)
    }
  }, [chapterId, shouldMount])

  if (!shouldMount) {
    return (
      <CommentsShellPlaceholder
        chapterId={chapterId}
        sectionRef={sectionRef}
      />
    )
  }

  const sectionProps: CommentsSectionProps = {
    novelId,
    chapterId,
    isAuthenticated,
    returnTo,
    initialShouldLoad: true,
  }

  return (
    <React.Suspense
      fallback={<CommentsShellPlaceholder chapterId={chapterId} />}
    >
      <DynamicCommentsSection {...sectionProps} />
    </React.Suspense>
  )
}
