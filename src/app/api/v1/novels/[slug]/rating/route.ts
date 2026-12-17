import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { ratingInputSchema } from "@/lib/schemas/rating";
import { ApiProblem, problemResponse } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { moderateText } from "@/server/moderation/ai-moderate";
import { CATALOG_CACHE_TAGS } from "@/server/services/catalog";
import { readJson } from "@/server/services/glossary";
import { deleteRating, RatingMuted, saveRating } from "@/server/services/ratings";

type Route = RouteContext<"/api/v1/novels/[slug]/rating">;

function revalidateNovel(novelId: string, slug: string) {
  revalidateTag(CATALOG_CACHE_TAGS.novel(novelId), { expire: 0 });
  revalidateTag(CATALOG_CACHE_TAGS.novelSlug(slug), { expire: 0 });
}

export const PUT = withApi<Route>(async (request, { actor, requestId, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const input = ratingInputSchema.parse(await readJson(request));
  const segment = (await route.params).slug;
  try {
    const { slug, rating } = await saveRating(segment, input, actor);
    const { id, novelId, review, moderationStatus, updatedAt } = rating;
    revalidateNovel(novelId, slug);
    if (review && (moderationStatus === "approved" || moderationStatus === "pending")) {
      after(async () => {
        await moderateText({ targetType: "rating", targetId: id, text: review, updatedAt });
        revalidateNovel(novelId, slug);
      });
    }
    return Response.json(rating);
  } catch (error) {
    if (!(error instanceof RatingMuted)) throw error;
    const response = problemResponse(error, requestId);
    return Response.json({ ...await response.json(), mutedUntil: error.mutedUntil }, {
      status: response.status, headers: response.headers,
    });
  }
}, { auth: true });

export const DELETE = withApi<Route>(async (_request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const { novelId, slug } = await deleteRating((await route.params).slug, actor);
  revalidateNovel(novelId, slug);
  return new Response(null, { status: 204 });
}, { auth: true });
