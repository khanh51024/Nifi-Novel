import { uuidSchema } from "@/lib/schemas/common";
import { studioStatsQuerySchema } from "@/lib/schemas/studio";
import { readListQuery } from "@/server/services/glossary";
import { getStudioStats, withStudioApi } from "@/server/services/studio-novels";

export const GET = withStudioApi<RouteContext<"/api/v1/studio/novels/[id]/stats">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const query = studioStatsQuerySchema.parse(readListQuery(request));
  return Response.json(await getStudioStats(id, query, actor));
});
