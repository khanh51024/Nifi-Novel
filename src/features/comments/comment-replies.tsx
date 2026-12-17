"use client"

import * as React from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { CornerDownRightIcon } from "lucide-react"

import { ErrorState } from "@/components/common/error-state"
import { Spinner } from "@/components/common/spinner"
import { formatNumber, t } from "@/components/i18n/t"
import { Button } from "@/components/ui/button"
import { CommentComposer } from "@/features/comments/comment-composer"
import { CommentItem } from "@/features/comments/comment-item"
import {
  fetchCommentReplies,
  shouldRetryCommunityQuery,
  type ReactionMutationResult,
} from "@/features/comments/comments-api"
import { CommunityApiError } from "@/features/reports/problem"
import type { Reply, RootComment } from "@/lib/contracts/community"

export interface CommentRepliesProps {
  rootComment: RootComment
  novelId: string
  chapterId: string | null
  isAuthenticated: boolean
  returnTo: string
  highlightedCommentId: string | null
  replying: boolean
  onCloseReplyComposer: () => void
  extraReplies: Reply[]
  onAddExtraReply: (reply: Reply) => void
  onReplaceExtraReply: (tempId: string, created: Reply) => void
  onRemoveExtraReply: (tempId: string) => void
  onUpdateReplyInTree: (updated: Reply) => void
  onDeleteReplyInTree: (replyId: string) => void
  onUpdateReplyReaction: (
    replyId: string,
    result: ReactionMutationResult
  ) => void
}

export function CommentReplies({
  rootComment,
  novelId,
  chapterId,
  isAuthenticated,
  returnTo,
  highlightedCommentId,
  replying,
  onCloseReplyComposer,
  extraReplies,
  onAddExtraReply,
  onReplaceExtraReply,
  onRemoveExtraReply,
  onUpdateReplyInTree,
  onDeleteReplyInTree,
  onUpdateReplyReaction,
}: CommentRepliesProps) {
  const [expanded, setExpanded] = React.useState(false)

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
    queryKey: ["comment-replies", rootComment.id],
    initialPageParam: undefined as string | undefined,
    enabled: expanded,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: shouldRetryCommunityQuery,
    queryFn: ({ pageParam, signal }) =>
      fetchCommentReplies({
        commentId: rootComment.id,
        cursor: pageParam,
        limit: 20,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })

  const fetchedReplies = React.useMemo(() => {
    if (!data) return []
    return data.pages.flatMap((page) => page.items)
  }, [data])

  const visibleReplies = React.useMemo(() => {
    const map = new Map<string, Reply>()
    const baseList = expanded ? fetchedReplies : rootComment.firstReplies
    for (const item of baseList) {
      map.set(item.id, item)
    }
    for (const item of extraReplies) {
      if (!map.has(item.id)) {
        map.set(item.id, item)
      }
    }
    return Array.from(map.values())
  }, [expanded, extraReplies, fetchedReplies, rootComment.firstReplies])

  const remainingBeforeExpand = Math.max(
    0,
    rootComment.replyCount - rootComment.firstReplies.length
  )
  const canLoadMore =
    (!expanded && remainingBeforeExpand > 0) || (expanded && Boolean(hasNextPage))

  const handleLoadMoreClick = () => {
    if (!expanded) {
      setExpanded(true)
      return
    }
    void fetchNextPage()
  }

  if (visibleReplies.length === 0 && !replying && !canLoadMore) {
    return null
  }

  const queryProblem =
    isError && error instanceof CommunityApiError ? error.problem : undefined

  return (
    <div className="mt-2 space-y-2.5 border-l-2 border-border/80 pl-3 sm:pl-4">
      {visibleReplies.map((reply) => (
        <CommentItem
          key={reply.id}
          comment={reply}
          isAuthenticated={isAuthenticated}
          returnTo={returnTo}
          isHighlighted={highlightedCommentId === reply.id}
          isReply
          onCommentUpdated={(updated) => {
            onUpdateReplyInTree({ ...updated, parentId: rootComment.id })
          }}
          onCommentDeleted={(deletedId) => {
            onDeleteReplyInTree(deletedId)
          }}
          onReactionUpdated={onUpdateReplyReaction}
        />
      ))}

      {expanded && isPending ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Spinner size="sm" label={t("comments.loadingReplies")} />
          <span>{t("comments.loadingReplies")}</span>
        </div>
      ) : null}

      {isError ? (
        <ErrorState
          code={queryProblem?.code ?? "INTERNAL"}
          message={error instanceof Error ? error.message : undefined}
          requestId={queryProblem?.requestId}
          retryAfter={queryProblem?.retryAfter}
          onRetry={() => {
            void refetch()
          }}
          className="py-4"
        />
      ) : null}

      {canLoadMore && !(expanded && isPending) ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          loading={isFetchingNextPage}
          onClick={handleLoadMoreClick}
          className="h-8 gap-1.5 px-2 text-xs font-medium text-primary hover:bg-accent"
        >
          <CornerDownRightIcon aria-hidden="true" className="size-3.5" />
          <span>
            {!expanded
              ? t("comments.loadMoreRepliesWithCount", {
                  count: formatNumber(remainingBeforeExpand),
                })
              : t("comments.loadMoreReplies")}
          </span>
        </Button>
      ) : null}

      {replying ? (
        <div className="pt-1">
          <CommentComposer
            novelId={novelId}
            chapterId={chapterId}
            parentId={rootComment.id}
            isAuthenticated={isAuthenticated}
            returnTo={returnTo}
            autoFocus
            onCancel={onCloseReplyComposer}
            onOptimisticCreate={(optimistic) => {
              onAddExtraReply({ ...optimistic, parentId: rootComment.id })
            }}
            onCreateSuccess={(tempId, created) => {
              onReplaceExtraReply(tempId, {
                ...created,
                parentId: rootComment.id,
              })
              onCloseReplyComposer()
            }}
            onCreateError={(tempId) => {
              onRemoveExtraReply(tempId)
            }}
          />
        </div>
      ) : null}
    </div>
  )
}
