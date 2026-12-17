import "server-only";

import { z } from "zod";
import { novelSlugSchema } from "@/lib/contracts/catalog";
import { ratingSchema, type Rating, type RatingPage } from "@/lib/contracts/rating";
import { uuidSchema } from "@/lib/schemas/common";
import { sanitizeCommentText } from "@/lib/schemas/community";
import type { RatingInput, RatingListQuery } from "@/lib/schemas/rating";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";
import { decodeGlossaryCursor, pageByCreation, parseDatabaseResult } from "./glossary";

const savedRatingSchema = z.object({ slug: novelSlugSchema, rating: ratingSchema });
const novelReferenceSchema = z.object({ novelId: uuidSchema, slug: novelSlugSchema });
const ratingRowsSchema = z.object({ items: z.array(ratingSchema), mine: ratingSchema.nullable() });
const mutedUntilSchema = z.union([z.iso.datetime({ offset: true }), z.literal("infinity")]);
const mutedErrorSchema = z.object({
  code: z.literal("PT403"),
  message: z.literal("Bạn đang bị hạn chế viết bình luận, nhận xét"),
  details: mutedUntilSchema,
});

export class RatingMuted extends ApiProblem {
  constructor(readonly mutedUntil: string, detail: string) {
    super("FORBIDDEN", { detail });
  }
}

function novelReference(segment: string) {
  const id = uuidSchema.safeParse(segment);
  return id.success
    ? { p_novel: id.data, p_slug: null }
    : { p_novel: null, p_slug: novelSlugSchema.parse(segment) };
}

function withAvatarUrl(rating: Rating): Rating {
  const user = rating.user;
  if (!user?.avatarUrl) return rating;
  const { publicUrl } = createPublicClient().storage.from("avatars").getPublicUrl(user.avatarUrl).data;
  return { ...rating, user: { ...user, avatarUrl: publicUrl } };
}

export async function saveRating(segment: string, input: RatingInput, actor: Actor) {
  const data = await rpc("save_novel_rating", {
    ...novelReference(segment),
    p_score: input.score,
    p_review: input.review === null ? null : sanitizeCommentText(input.review) || null,
  }, actor).catch((error: unknown) => {
    const muted = mutedErrorSchema.safeParse(error);
    if (muted.success) throw new RatingMuted(muted.data.details, muted.data.message);
    throw error;
  });
  const { slug, rating } = parseDatabaseResult(savedRatingSchema, data);
  return { slug, rating: withAvatarUrl(rating) };
}

export async function deleteRating(segment: string, actor: Actor) {
  const data = await rpc("remove_novel_rating", novelReference(segment), actor);
  return parseDatabaseResult(novelReferenceSchema, data);
}

export async function listRatings(slug: string, { cursor, limit }: RatingListQuery, actor: Actor | null): Promise<RatingPage> {
  const after = decodeGlossaryCursor(cursor);
  const { data, error } = await getServiceClient().rpc("list_novel_ratings", {
    p_actor: actor?.userId ?? null,
    p_slug: slug,
    p_after_created_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_limit: limit,
  });
  if (error) throw error;
  const { items: rows, mine } = parseDatabaseResult(ratingRowsSchema, data);
  const { items, nextCursor } = pageByCreation(rows, limit);
  return { items: items.map(withAvatarUrl), nextCursor, mine: mine && withAvatarUrl(mine) };
}
