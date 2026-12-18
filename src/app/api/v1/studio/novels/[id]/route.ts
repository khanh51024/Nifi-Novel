import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { getStudioNovel } from "@/server/services/studio-novels";

export const GET = withApi<RouteContext<"/api/v1/studio/novels/[id]">>(async (_request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  return Response.json(await getStudioNovel(id, actor));
}, { auth: true });
