"use client"

import { z } from "zod"

import { t } from "@/components/i18n/t"
import {
  CommunityApiError,
  formatCommunityProblem,
  parseCommunityProblem,
} from "@/features/reports/problem"
import {
  commentPageSchema,
  commentSchema,
  replyPageSchema,
  stickerListSchema,
  type Comment,
  type CommentPage,
  type ReactionCounts,
  type ReactionType,
  type ReplyPage,
  type StickerList,
} from "@/lib/contracts/community"
import { appealCreatedSchema, type AppealCreated } from "@/lib/contracts/moderation"
import {
  COMMENT_IDEMPOTENCY_HEADER,
  commentCreateInputSchema,
  commentEditInputSchema,
  commentIdempotencyKeySchema,
  reactionInputSchema,
  type CommentCreateInput,
  type CommentEditInput,
} from "@/lib/schemas/community"
import { appealInputSchema, type AppealInput } from "@/lib/schemas/moderation"

const reactionResultSchema = z.object({
  reactionCounts: commentSchema.shape.reactionCounts,
  reactionTotal: commentSchema.shape.reactionTotal,
  myReaction: commentSchema.shape.myReaction,
})

export type ReactionMutationResult = {
  reactionCounts: ReactionCounts
  reactionTotal: number
  myReaction: ReactionType | null
}

async function requestCommunityJson<T>(
  input: string,
  init: RequestInit & {
    fallbackError: string
    conflictMessage?: string
  },
  parse: (raw: unknown) => T
): Promise<T> {
  const { fallbackError, conflictMessage, headers, ...rest } = init
  let response: Response

  try {
    response = await fetch(input, {
      ...rest,
      credentials: "same-origin",
      headers,
    })
  } catch {
    throw new CommunityApiError(
      { status: 0, code: "NETWORK" },
      t("errors.NETWORK")
    )
  }

  if (!response.ok) {
    const problem = await parseCommunityProblem(response, fallbackError)
    const message = formatCommunityProblem(problem, { conflictMessage })
    throw new CommunityApiError(problem, message)
  }

  if (response.status === 204) {
    return parse(undefined)
  }

  const raw: unknown = await response.json()
  return parse(raw)
}

export function shouldRetryCommunityQuery(
  failureCount: number,
  error: unknown
): boolean {
  if (failureCount >= 2) return false
  if (error instanceof CommunityApiError) {
    const { status, code } = error.problem
    return status === 0 || (status === 503 && code !== "MAINTENANCE")
  }
  return false
}

export async function fetchCommentsPage(params: {
  novelId: string
  chapterId?: string | null
  sort: "newest" | "top"
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<CommentPage> {
  const search = new URLSearchParams({
    novelId: params.novelId,
    sort: params.sort,
    limit: String(params.limit ?? 20),
  })
  if (params.chapterId) {
    search.set("chapterId", params.chapterId)
  }
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }

  return requestCommunityJson(
    `/api/v1/comments?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("comments.errors.loadList"),
    },
    (raw) => commentPageSchema.parse(raw)
  )
}

export async function fetchCommentReplies(params: {
  commentId: string
  cursor?: string
  limit?: number
  signal?: AbortSignal
}): Promise<ReplyPage> {
  const search = new URLSearchParams({
    limit: String(params.limit ?? 20),
  })
  if (params.cursor) {
    search.set("cursor", params.cursor)
  }

  return requestCommunityJson(
    `/api/v1/comments/${encodeURIComponent(params.commentId)}/replies?${search.toString()}`,
    {
      method: "GET",
      signal: params.signal,
      fallbackError: t("comments.errors.loadReplies"),
    },
    (raw) => replyPageSchema.parse(raw)
  )
}

export async function fetchStickers(signal?: AbortSignal): Promise<StickerList> {
  return requestCommunityJson(
    "/api/v1/stickers",
    {
      method: "GET",
      signal,
      fallbackError: t("comments.errors.loadStickers"),
    },
    (raw) => stickerListSchema.parse(raw)
  )
}

export async function createComment(
  input: CommentCreateInput,
  idempotencyKey: string
): Promise<Comment> {
  const payload = commentCreateInputSchema.parse(input)
  const validKey = commentIdempotencyKeySchema.parse(idempotencyKey)

  return requestCommunityJson(
    "/api/v1/comments",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [COMMENT_IDEMPOTENCY_HEADER]: validKey,
      },
      body: JSON.stringify(payload),
      fallbackError: t("comments.errors.create"),
    },
    (raw) => commentSchema.parse(raw)
  )
}

export async function editComment(
  commentId: string,
  input: CommentEditInput
): Promise<Comment> {
  const payload = commentEditInputSchema.parse(input)

  return requestCommunityJson(
    `/api/v1/comments/${encodeURIComponent(commentId)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      fallbackError: t("comments.errors.edit"),
    },
    (raw) => commentSchema.parse(raw)
  )
}

export async function deleteComment(commentId: string): Promise<void> {
  await requestCommunityJson(
    `/api/v1/comments/${encodeURIComponent(commentId)}`,
    {
      method: "DELETE",
      fallbackError: t("comments.errors.delete"),
    },
    () => undefined
  )
}

export async function setCommentReaction(
  commentId: string,
  reaction: ReactionType
): Promise<ReactionMutationResult> {
  const payload = reactionInputSchema.parse({ reaction })

  return requestCommunityJson(
    `/api/v1/comments/${encodeURIComponent(commentId)}/reaction`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      fallbackError: t("comments.errors.reaction"),
    },
    (raw) => reactionResultSchema.parse(raw)
  )
}

export async function removeCommentReaction(
  commentId: string
): Promise<ReactionMutationResult> {
  return requestCommunityJson(
    `/api/v1/comments/${encodeURIComponent(commentId)}/reaction`,
    {
      method: "DELETE",
      fallbackError: t("comments.errors.reaction"),
    },
    (raw) => reactionResultSchema.parse(raw)
  )
}

export async function appealModeration(
  appealQueueId: string,
  input: AppealInput
): Promise<AppealCreated> {
  const payload = appealInputSchema.parse(input)

  return requestCommunityJson(
    `/api/v1/moderation/${encodeURIComponent(appealQueueId)}/appeal`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      fallbackError: t("comments.errors.appeal"),
      conflictMessage: t("comments.appealAlreadySubmitted"),
    },
    (raw) => appealCreatedSchema.parse(raw)
  )
}
