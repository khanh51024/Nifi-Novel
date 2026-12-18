import { chapterSubmitInputSchema } from "@/lib/schemas/studio";
import { readStudioChapterJson, submitStudioChapters, withStudioChapterApi } from "@/server/services/studio-chapters";

export const POST = withStudioChapterApi<RouteContext<"/api/v1/novels/[slug]/chapters/submit">>(
  async (request, actor, route) => {
    const input = chapterSubmitInputSchema.parse(await readStudioChapterJson(request));
    return Response.json(await submitStudioChapters((await route.params).slug, input, actor));
  },
  { write: true },
);
