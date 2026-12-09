import { z } from "zod";
import { chapterNumberSchema, novelSlugSchema } from "@/lib/contracts/catalog";
import { ApiProblem } from "@/server/http/errors";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { getChapter } from "@/server/services/catalog";

const chapterParamsSchema = z.object({
  slug: novelSlugSchema,
  number: z.string().regex(/^\d+$/).transform(Number).pipe(chapterNumberSchema),
});

export const GET = withPublicCatalogApi<RouteContext<"/api/v1/novels/[slug]/chapters/[number]">>(
  async (_request, { route, includeMature }) => {
    const { slug, number } = chapterParamsSchema.parse(await route.params);
    const chapter = await getChapter(slug, number, { includeMature });
    if (!chapter) throw new ApiProblem("NOT_FOUND");
    return Response.json(chapter);
  },
  { variesByMaturity: true },
);
