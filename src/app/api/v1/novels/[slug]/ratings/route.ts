import { novelSlugSchema } from "@/lib/contracts/catalog";
import { ratingListQuerySchema } from "@/lib/schemas/rating";
import { getActor } from "@/server/auth/get-actor";
import { enforcePublicRateLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { readListQuery } from "@/server/services/glossary";
import { listRatings } from "@/server/services/ratings";

export const GET = withApi<RouteContext<"/api/v1/novels/[slug]/ratings">>(async (request, { route }) => {
  await enforcePublicRateLimit(request, "community");
  const slug = novelSlugSchema.parse((await route.params).slug);
  const query = ratingListQuerySchema.parse(readListQuery(request));
  return Response.json(await listRatings(slug, query, await getActor()), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
