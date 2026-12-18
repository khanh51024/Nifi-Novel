import "server-only";

import { z } from "zod";
import {
  commentPageSchema, commentSchema, reactionCountsSchema, reactionTypeSchema, replyPageSchema,
  reportCreatedSchema, stickerListSchema, type Comment,
} from "@/lib/contracts/community";
import { uuidSchema } from "@/lib/schemas/common";
import type { CommentCreateInput, CommentEditInput, CommentListQuery, ReplyListQuery, ReportInput } from "@/lib/schemas/community";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { parseDatabaseResult } from "./glossary";

type CommentScope = { novelId: string; chapterId: string | null; sort: "newest" | "top" }
  | { parentId: string; sort: "newest" };

const cursorSchema = z.strictObject({
  scope: z.string(),
  id: uuidSchema,
  createdAt: z.iso.datetime({ offset: true }),
  reactionTotal: z.int32().nonnegative(),
});

const reactionResultSchema = z.object({
  reactionCounts: reactionCountsSchema,
  reactionTotal: z.int().nonnegative(),
  myReaction: reactionTypeSchema.nullable(),
});

const commentWriteSchema = commentSchema.extend({ needsModeration: z.boolean().optional() });
const mutedUntilSchema = z.union([z.iso.datetime({ offset: true }), z.literal("infinity")]);

class CommentMuted extends ApiProblem {
  constructor(readonly mutedUntil: string, detail: string) {
    super("FORBIDDEN", { detail });
  }
}

async function communityRpc(name: string, args: Record<string, unknown>, actor: Actor | null) {
  const { data, error } = await getServiceClient().rpc(name, { ...args, p_actor: actor?.userId ?? null });
  if (error) {
    if (error.code === "PT422") throw new ApiProblem("CONTENT_BLOCKED", { detail: error.message });
    if (error.code === "PT403" && error.message === "Bạn đang bị hạn chế bình luận") {
      const mutedUntil = mutedUntilSchema.safeParse(error.details);
      if (mutedUntil.success) throw new CommentMuted(mutedUntil.data, error.message);
    }
    throw error;
  }
  return data;
}

export async function commentWriteResponse(requestId: string, write: () => Promise<Response>) {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof CommentMuted)) throw error;
    const problem = problemResponse(error, requestId);
    return Response.json({ ...await problem.json(), mutedUntil: error.mutedUntil }, {
      status: problem.status, headers: problem.headers,
    });
  }
}

function decodeCursor(cursor: string | undefined, scope: string) {
  if (cursor === undefined) return null;
  try {
    if (cursor.length > 350) throw new Error();
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw new Error();
    const decoded = cursorSchema.parse(JSON.parse(bytes.toString("utf8")));
    if (decoded.scope !== scope) throw new Error();
    return decoded;
  } catch {
    throw new ApiProblem("VALIDATION_FAILED");
  }
}

export function getStickerPublicUrl(path: string, { storage } = createPublicClient()) {
  return storage.from("stickers").getPublicUrl(path).data.publicUrl;
}

function withMediaUrls<T extends Comment>(comment: T): T {
  const { author, sticker } = comment;
  if (!author?.avatarUrl && !sticker) return comment;
  const client = createPublicClient();
  return {
    ...comment,
    author: author?.avatarUrl
      ? { ...author, avatarUrl: client.storage.from("avatars").getPublicUrl(author.avatarUrl).data.publicUrl } : author,
    sticker: sticker ? { ...sticker, url: getStickerPublicUrl(sticker.url, client) } : null,
  };
}

async function listCommentRows(scope: CommentScope, { cursor, limit }: ReplyListQuery, actor: Actor | null) {
  const scopeKey = "parentId" in scope
    ? scope.parentId : `${scope.novelId}/${scope.chapterId ?? ""}/${scope.sort}`;
  const after = decodeCursor(cursor, scopeKey);
  const data = await communityRpc("list_comments", {
    p_novel: "novelId" in scope ? scope.novelId : null,
    p_chapter: "chapterId" in scope ? scope.chapterId : null,
    p_parent: "parentId" in scope ? scope.parentId : null,
    p_sort: scope.sort,
    p_after_created_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_after_reaction_total: scope.sort === "top" ? after?.reactionTotal ?? null : null,
    p_limit: limit,
  }, actor);
  const rows = parseDatabaseResult(z.array(cursorSchema.omit({ scope: true }).loose()), data);
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = last && rows.length > limit ? Buffer.from(JSON.stringify({
    scope: scopeKey, id: last.id, createdAt: last.createdAt, reactionTotal: last.reactionTotal,
  })).toString("base64url") : null;
  return { items, nextCursor };
}

export async function listComments(query: CommentListQuery, actor: Actor | null) {
  const page = await listCommentRows({ ...query, chapterId: query.chapterId ?? null }, query, actor);
  const result = parseDatabaseResult(commentPageSchema, page);
  return {
    ...result, items: result.items.map((root) => ({
      ...withMediaUrls(root), firstReplies: root.firstReplies.map(withMediaUrls),
    })),
  };
}

export async function listReplies(parentId: string, query: ReplyListQuery, actor: Actor | null) {
  const page = await listCommentRows({ parentId, sort: "newest" }, query, actor);
  const result = parseDatabaseResult(replyPageSchema, page);
  return { ...result, items: result.items.map(withMediaUrls) };
}

export async function createComment(input: CommentCreateInput, key: string, actor: Actor) {
  const data = await communityRpc("create_comment", {
    p_novel: input.novelId, p_chapter: input.chapterId, p_parent: input.parentId,
    p_body: input.body, p_gif: input.gif, p_sticker: input.stickerId,
    p_spoiler: input.isSpoiler, p_idempotency_key: key.toLowerCase(),
  }, actor);
  const { needsModeration, ...comment } = parseDatabaseResult(commentWriteSchema, data);
  return { comment: withMediaUrls(comment), needsModeration: needsModeration === true };
}

export async function editComment(id: string, input: CommentEditInput, actor: Actor) {
  const data = await communityRpc("edit_comment", { p_comment: id, p_body: input.body }, actor);
  return withMediaUrls(parseDatabaseResult(commentSchema, data));
}

export async function deleteComment(id: string, actor: Actor) {
  const staffSession = actor.aal === "aal2" && actor.roles.some((role) => role === "moderator" || role === "admin");
  await communityRpc("delete_comment", { p_comment: id, ...(staffSession && { p_staff_session: true }) }, actor);
}

export async function setReaction(id: string, reaction: z.infer<typeof reactionTypeSchema> | null, actor: Actor) {
  const data = await communityRpc("set_reaction", { p_comment: id, p_reaction: reaction, p_return_snapshot: true }, actor);
  return parseDatabaseResult(reactionResultSchema, data);
}

export async function listStickers() {
  const client = createPublicClient();
  const { data, error } = await client.from("stickers").select("id,pack,name,storage_path")
    .eq("is_active", true).order("pack").order("sort_order").order("id");
  if (error) throw error;
  const packs = new Map<string, { id: number; pack: string; name: string; url: string }[]>();
  for (const { id, pack, name, storage_path } of data) {
    const stickers = packs.get(pack) ?? [];
    stickers.push({ id, pack, name, url: getStickerPublicUrl(storage_path, client) });
    packs.set(pack, stickers);
  }
  return parseDatabaseResult(stickerListSchema, { packs: [...packs].map(([pack, stickers]) => ({ pack, stickers })) });
}

export async function createReport(input: ReportInput, actor: Actor, key?: string) {
  const id = await communityRpc("create_report", {
    p_target_type: input.targetType, p_target: input.targetId, p_reason: input.reason, p_detail: input.detail,
    ...(key !== undefined && { p_idempotency_key: key }),
  }, actor);
  return parseDatabaseResult(reportCreatedSchema, { id });
}
