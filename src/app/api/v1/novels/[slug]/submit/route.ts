import { schedulePublicationModeration } from "@/server/moderation/ai-moderate";
import { submitStudioNovel, withStudioApi } from "@/server/services/studio-novels";

export const POST = withStudioApi<RouteContext<"/api/v1/novels/[slug]/submit">>(async (_request, actor, route) => {
  const result = await submitStudioNovel((await route.params).slug, actor);
  schedulePublicationModeration(actor, { queueId: result.queueId });
  return Response.json(result);
});
