import { submitStudioNovel, withStudioApi } from "@/server/services/studio-novels";

export const POST = withStudioApi<RouteContext<"/api/v1/novels/[slug]/submit">>(async (_request, actor, route) => {
  return Response.json(await submitStudioNovel((await route.params).slug, actor));
});
