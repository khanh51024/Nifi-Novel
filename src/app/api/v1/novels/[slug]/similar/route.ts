import { novelSlugSchema } from "@/lib/contracts/catalog";
import { rankingQuerySchema } from "@/lib/schemas/catalog";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { getSimilar } from "@/server/services/catalog";
import { z } from "zod";

const querySchema = rankingQuerySchema.pick({ limit: true }).extend({
  limit: rankingQuerySchema.shape.limit.removeDefault().pipe(z.number().max(12)).default(12),
});

export const GET = withPublicCatalogApi<RouteContext<"/api/v1/novels/[slug]/similar">>(
  async (request, { route, includeMature }) => {
    const slug = novelSlugSchema.parse((await route.params).slug);
    const { limit } = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return Response.json(await getSimilar(slug, limit, { includeMature }));
  },
  { variesByMaturity: true },
);
