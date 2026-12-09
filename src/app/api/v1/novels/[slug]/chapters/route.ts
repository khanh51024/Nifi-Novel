import { novelSlugSchema } from "@/lib/contracts/catalog";
import { tocQuerySchema } from "@/lib/schemas/catalog";
import { ApiProblem } from "@/server/http/errors";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { getToc } from "@/server/services/catalog";

export const GET = withPublicCatalogApi<RouteContext<"/api/v1/novels/[slug]/chapters">>(
  async (request, { route, includeMature }) => {
    const slug = novelSlugSchema.parse((await route.params).slug);
    const { from, to } = tocQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    const toc = await getToc(slug, from, to, { includeMature });
    if (!toc) throw new ApiProblem("NOT_FOUND");
    return Response.json(toc);
  },
  { variesByMaturity: true },
);
