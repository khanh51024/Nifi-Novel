import { chapterSubmitInputSchema } from "@/lib/schemas/studio";
import { schedulePublicationModeration } from "@/server/moderation/ai-moderate";
import { readStudioChapterJson, submitStudioChapters, withStudioChapterApi } from "@/server/services/studio-chapters";

export const POST = withStudioChapterApi<RouteContext<"/api/v1/novels/[slug]/chapters/submit">>(
  async (request, actor, route) => {
    const input = chapterSubmitInputSchema.parse(await readStudioChapterJson(request));
    const result = await submitStudioChapters((await route.params).slug, input, actor);
    if (result.submitted > 0) schedulePublicationModeration(actor, { chapterIds: input.chapterIds });
    return Response.json(result);
  },
  { write: true },
);
