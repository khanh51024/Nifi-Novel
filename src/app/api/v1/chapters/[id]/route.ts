import { uuidSchema } from "@/lib/schemas/common";
import { chapterUpdateInputSchema } from "@/lib/schemas/studio";
import { schedulePublicationModeration } from "@/server/moderation/ai-moderate";
import {
  deleteStudioChapter, getStudioChapter, readStudioChapterJson, updateStudioChapter, withStudioChapterApi,
} from "@/server/services/studio-chapters";

type Context = RouteContext<"/api/v1/chapters/[id]">;

export const GET = withStudioChapterApi<Context>(async (_request, actor, route) => {
  return Response.json(await getStudioChapter(uuidSchema.parse((await route.params).id), actor));
});

export const PATCH = withStudioChapterApi<Context>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = chapterUpdateInputSchema.parse(await readStudioChapterJson(request));
  const result = await updateStudioChapter(id, input, actor);
  if (result.applied === "revision") schedulePublicationModeration(actor, { revisionId: result.revisionId });
  return Response.json(result);
}, { write: true });

export const DELETE = withStudioChapterApi<Context>(async (_request, actor, route) => {
  await deleteStudioChapter(uuidSchema.parse((await route.params).id), actor);
  return new Response(null, { status: 204 });
}, { write: true });
