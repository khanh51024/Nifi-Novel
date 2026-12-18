import { uuidSchema } from "@/lib/schemas/common";
import { studioChapterListQuerySchema } from "@/lib/schemas/studio";
import { listStudioChapters, withStudioChapterApi } from "@/server/services/studio-chapters";

export const GET = withStudioChapterApi<RouteContext<"/api/v1/studio/novels/[id]/chapters">>(
  async (request, actor, route) => {
    const id = uuidSchema.parse((await route.params).id);
    const query = studioChapterListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return Response.json(await listStudioChapters(id, query, actor));
  },
);
