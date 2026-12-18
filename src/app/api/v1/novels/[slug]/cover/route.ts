import { uploadStudioCover, withStudioApi } from "@/server/services/studio-novels";

export const POST = withStudioApi<RouteContext<"/api/v1/novels/[slug]/cover">>(async (request, actor, route) => {
  return Response.json(await uploadStudioCover((await route.params).slug, request, actor));
});
