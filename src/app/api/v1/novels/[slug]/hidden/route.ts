import { readJson } from "@/server/services/glossary";
import { setStudioNovelHidden, withStudioApi } from "@/server/services/studio-novels";

export const PUT = withStudioApi<RouteContext<"/api/v1/novels/[slug]/hidden">>(async (request, actor, route) => {
  return Response.json(await setStudioNovelHidden((await route.params).slug, await readJson(request), actor));
});
