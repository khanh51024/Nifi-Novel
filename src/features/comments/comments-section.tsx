"use client"

import * as React from "react"
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { MessageSquareIcon } from "lucide-react"

import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { LoadingState } from "@/components/common/loading-state"
import { CommentSkeleton } from "@/components/common/skeletons"
import { t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { CommentComposer } from "@/features/comments/comment-composer"
import { CommentItem } from "@/features/comments/comment-item"
import { CommentReplies } from "@/features/comments/comment-replies"
import {
  fetchCommentsPage,
  shouldRetryCommunityQuery,
  type ReactionMutationResult,
} from "@/features/comments/comments-api"
import { CommunityApiError } from "@/features/reports/problem"
import type {
  Comment,
  CommentPage,
  Reply,
  ReplyPage,
  RootComment,
} from "@/lib/contracts/community"

type CommentSort = "newest" | "top"

function toRootComment(comment: Comment): RootComment {
  return {
    ...comment,
    parentId: null,
    firstReplies: [],
  }
}

export function CommentsListSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <CommentSkeleton />
      <CommentSkeleton />
      <CommentSkeleton />
    </div>
  )
}

export interface CommentsSectionProps {
  novelId: string
  chapterId?: string | null
  isAuthenticated: boolean
  returnTo: string
  initialShouldLoad?: boolean
}

export function CommentsSection({
  novelId,
  chapterId = null,
  isAuthenticated,
  returnTo,
  initialShouldLoad = false,
}: CommentsSectionProps) {
  const headingId = React.useId()
  const sectionRef = React.useRef<HTMLElement>(null)
  const queryClient = useQueryClient()

  const [shouldLoad, setShouldLoad] = React.useState(initialShouldLoad)
  const [sort, setSort] = React.useState<CommentSort>("newest")
  const [pinnedComments, setPinnedComments] = React.useState<RootComment[]>([])
  const [extraRepliesByParent, setExtraRepliesByParent] = React.useState<
    Record<string, Reply[]>
  >({})
  const [replyingToId, setReplyingToId] = React.useState<string | null>(null)
  const [highlightedId, setHighlightedId] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (shouldLoad) return

    const hasCommentHash = () => window.location.hash.startsWith("#comment")
    if (hasCommentHash() || typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setShouldLoad(true), 0)
      return () => window.clearTimeout(timer)
    }

    const element = sectionRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true)
          observer.disconnect()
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
        setShouldLoad(true)
        observer.disconnect()
      }
    }
    window.addEventListener("hashchange", handleHashChange)

    return () => {
      observer.disconnect()
      window.removeEventListener("hashchange", handleHashChange)
    }
  }, [chapterId, shouldLoad])

  const queryKey = React.useMemo(
    () => ["comments", novelId, chapterId, sort] as const,
    [novelId, chapterId, sort]
  )

  const {
    data,
    isPending,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    enabled: shouldLoad,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: shouldRetryCommunityQuery,
    queryFn: ({ pageParam, signal }) =>
      fetchCommentsPage({
        novelId,
        chapterId,
        sort,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })

  const serverComments = React.useMemo(() => {
    if (!data) return []
    return data.pages.flatMap((page) => page.items)
  }, [data])

  const visibleComments = React.useMemo(() => {
    const serverIds = new Set(serverComments.map((item) => item.id))
    const visiblePinned = pinnedComments.filter((item) => !serverIds.has(item.id))
    return [...visiblePinned, ...serverComments]
  }, [pinnedComments, serverComments])

  const lastScrolledHashRef = React.useRef<string | null>(null)
  const highlightClearTimerRef = React.useRef<number | null>(null)

  // Scroll to #comment-<id> once loaded and whenever the URL hash changes to another comment.
  React.useEffect(() => {
    if (isPending || visibleComments.length === 0) return

    let rafId = 0

    const scrollToHashTarget = (force: boolean) => {
      const hash = window.location.hash
      if (!hash.startsWith("#comment-")) return
      if (!force && lastScrolledHashRef.current === hash) return

      const targetId = hash.slice("#comment-".length)
      if (!targetId) return

      const element = document.getElementById(`comment-${targetId}`)
      if (!element) return

      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(() => {
        lastScrolledHashRef.current = hash
        element.scrollIntoView({
          behavior: "auto",
          block: "center",
        })
        setHighlightedId(targetId)
        if (highlightClearTimerRef.current !== null) {
          window.clearTimeout(highlightClearTimerRef.current)
        }
        highlightClearTimerRef.current = window.setTimeout(() => {
          setHighlightedId((prev) => (prev === targetId ? null : prev))
        }, 2500)
      })
    }

    scrollToHashTarget(false)

    const handleHashChange = () => {
      scrollToHashTarget(true)
    }

    window.addEventListener("hashchange", handleHashChange)
    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      window.cancelAnimationFrame(rafId)
    }
  }, [isPending, visibleComments.length])

  React.useEffect(() => {
    return () => {
      if (highlightClearTimerRef.current !== null) {
        window.clearTimeout(highlightClearTimerRef.current)
      }
    }
  }, [])

  const mapAllCommentLists = React.useCallback(
    (mapper: (item: RootComment) => RootComment | null) => {
      setPinnedComments((prev) =>
        prev
          .map(mapper)
          .filter((item): item is RootComment => item !== null)
      )

      queryClient.setQueriesData<InfiniteData<CommentPage>>(
        { queryKey: ["comments", novelId, chapterId] },
        (old) => {
          if (!old) return old
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items
                .map(mapper)
                .filter((item): item is RootComment => item !== null),
            })),
          }
        }
      )
    },
    [chapterId, novelId, queryClient]
  )

  const handleRootUpdated = React.useCallback(
    (updated: Comment) => {
      mapAllCommentLists((item) =>
        item.id === updated.id
          ? {
              ...updated,
              parentId: null,
              firstReplies: item.firstReplies,
            }
          : item
      )
    },
    [mapAllCommentLists]
  )

  const handleRootDeleted = React.useCallback(
    (commentId: string) => {
      mapAllCommentLists((item) => {
        if (item.id !== commentId) return item
        if (item.replyCount === 0) return null
        return {
          ...item,
          author: null,
          body: null,
          gif: null,
          sticker: null,
          isDeleted: true,
          canDelete: false,
          editableUntil: null,
        }
      })
    },
    [mapAllCommentLists]
  )

  const handleRootReactionUpdated = React.useCallback(
    (commentId: string, result: ReactionMutationResult) => {
      mapAllCommentLists((item) =>
        item.id === commentId
          ? {
              ...item,
              reactionCounts: result.reactionCounts,
              reactionTotal: result.reactionTotal,
              myReaction: result.myReaction,
            }
          : item
      )
    },
    [mapAllCommentLists]
  )

  const mapReplyInAllStores = React.useCallback(
    (parentId: string, mapper: (reply: Reply) => Reply | null) => {
      setExtraRepliesByParent((prev) => {
        const list = prev[parentId]
        if (!list) return prev
        return {
          ...prev,
          [parentId]: list
            .map(mapper)
            .filter((item): item is Reply => item !== null),
        }
      })

      mapAllCommentLists((root) => {
        if (root.id !== parentId) return root
        const nextFirst = root.firstReplies
          .map(mapper)
          .filter((item): item is Reply => item !== null)
        const removedCount = root.firstReplies.length - nextFirst.length
        return {
          ...root,
          replyCount: Math.max(0, root.replyCount - removedCount),
          firstReplies: nextFirst,
        }
      })

      queryClient.setQueryData<InfiniteData<ReplyPage>>(
        ["comment-replies", parentId],
        (old) => {
          if (!old) return old
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items
                .map(mapper)
                .filter((item): item is Reply => item !== null),
            })),
          }
        }
      )
    },
    [mapAllCommentLists, queryClient]
  )

  const problem =
    isError && error instanceof CommunityApiError ? error.problem : undefined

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
            {chapterId ? t("comments.chapterHeading") : t("comments.novelHeading")}
          </h2>
        </div>

        <div
          role="group"
          aria-label={t("comments.sortLabel")}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
        >
          <Button
            type="button"
            size="sm"
            variant={sort === "newest" ? "secondary" : "ghost"}
            aria-pressed={sort === "newest"}
            onClick={() => {
              setShouldLoad(true)
              setSort("newest")
            }}
            className="h-8 px-3 text-xs"
          >
            {t("comments.sortNewest")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={sort === "top" ? "secondary" : "ghost"}
            aria-pressed={sort === "top"}
            onClick={() => {
              setShouldLoad(true)
              setSort("top")
            }}
            className="h-8 px-3 text-xs"
          >
            {t("comments.sortTop")}
          </Button>
        </div>
      </div>

      <CommentComposer
        novelId={novelId}
        chapterId={chapterId}
        parentId={null}
        isAuthenticated={isAuthenticated}
        returnTo={returnTo}
        onOptimisticCreate={(optimistic) => {
          setShouldLoad(true)
          setPinnedComments((prev) => [toRootComment(optimistic), ...prev])
        }}
        onCreateSuccess={(tempId, created) => {
          setPinnedComments((prev) =>
            prev.map((item) =>
              item.id === tempId ? toRootComment(created) : item
            )
          )
        }}
        onCreateError={(tempId) => {
          setPinnedComments((prev) => prev.filter((item) => item.id !== tempId))
        }}
      />

      {!shouldLoad ? (
        <CommentsListSkeleton />
      ) : isPending ? (
        <LoadingState
          isLoading
          stage="skeleton"
          skeleton={<CommentsListSkeleton />}
          label={t("comments.loadingList")}
        />
      ) : isError ? (
        <ErrorState
          code={problem?.code ?? "INTERNAL"}
          title={t("comments.errorTitle")}
          message={error instanceof Error ? error.message : undefined}
          requestId={problem?.requestId}
          retryAfter={problem?.retryAfter}
          onRetry={() => {
            void refetch()
          }}
        />
      ) : visibleComments.length === 0 ? (
        <EmptyState
          icon={<MessageSquareIcon className="size-5" />}
          title={t("comments.emptyTitle")}
          description={t("comments.emptyDesc")}
        />
      ) : (
        <section
          aria-label={t("comments.listAria")}
          className="space-y-3"
        >
          {visibleComments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              isAuthenticated={isAuthenticated}
              returnTo={returnTo}
              isHighlighted={highlightedId === comment.id}
              onStartReply={() =>
                setReplyingToId((prev) =>
                  prev === comment.id ? null : comment.id
                )
              }
              onCommentUpdated={handleRootUpdated}
              onCommentDeleted={handleRootDeleted}
              onReactionUpdated={handleRootReactionUpdated}
            >
              <CommentReplies
                rootComment={comment}
                novelId={novelId}
                chapterId={chapterId}
                isAuthenticated={isAuthenticated}
                returnTo={returnTo}
                highlightedCommentId={highlightedId}
                replying={replyingToId === comment.id}
                onCloseReplyComposer={() => setReplyingToId(null)}
                extraReplies={extraRepliesByParent[comment.id] ?? []}
                onAddExtraReply={(reply) => {
                  setExtraRepliesByParent((prev) => ({
                    ...prev,
                    [comment.id]: [...(prev[comment.id] ?? []), reply],
                  }))
                  mapAllCommentLists((item) =>
                    item.id === comment.id
                      ? { ...item, replyCount: item.replyCount + 1 }
                      : item
                  )
                }}
                onReplaceExtraReply={(tempId, created) => {
                  setExtraRepliesByParent((prev) => ({
                    ...prev,
                    [comment.id]: (prev[comment.id] ?? []).map((r) =>
                      r.id === tempId ? created : r
                    ),
                  }))
                }}
                onRemoveExtraReply={(tempId) => {
                  setExtraRepliesByParent((prev) => ({
                    ...prev,
                    [comment.id]: (prev[comment.id] ?? []).filter(
                      (r) => r.id !== tempId
                    ),
                  }))
                  mapAllCommentLists((item) =>
                    item.id === comment.id
                      ? { ...item, replyCount: Math.max(0, item.replyCount - 1) }
                      : item
                  )
                }}
                onUpdateReplyInTree={(updated) => {
                  mapReplyInAllStores(comment.id, (r) =>
                    r.id === updated.id ? updated : r
                  )
                }}
                onDeleteReplyInTree={(replyId) => {
                  mapReplyInAllStores(comment.id, (r) =>
                    r.id === replyId ? null : r
                  )
                }}
                onUpdateReplyReaction={(replyId, result) => {
                  mapReplyInAllStores(comment.id, (r) =>
                    r.id === replyId
                      ? {
                          ...r,
                          reactionCounts: result.reactionCounts,
                          reactionTotal: result.reactionTotal,
                          myReaction: result.myReaction,
                        }
                      : r
                  )
                }}
              />
            </CommentItem>
          ))}

          {hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                size="md"
                loading={isFetchingNextPage}
                onClick={() => {
                  void fetchNextPage()
                }}
              >
                {t("comments.loadMore")}
              </Button>
            </div>
          ) : null}
        </section>
      )}
    </section>
  )
}
