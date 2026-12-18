import { chapterOrderInputSchema } from "@/lib/schemas/studio";
import { readStudioChapterJson, reorderStudioChapters, withStudioChapterApi } from "@/server/services/studio-chapters";

export const PUT = withStudioChapterApi<RouteContext<"/api/v1/novels/[slug]/chapters/order">>(
  async (request, actor, route) => {
    const input = chapterOrderInputSchema.parse(await readStudioChapterJson(request));
    await reorderStudioChapters((await route.params).slug, input, actor);
    return new Response(null, { status: 204 });
  },
  { write: true },
);
