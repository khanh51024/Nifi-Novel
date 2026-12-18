import { importStudioChapters, withStudioChapterApi } from "@/server/services/studio-chapters";

export const POST = withStudioChapterApi<RouteContext<"/api/v1/novels/[slug]/chapters/import">>(
  async (request, actor, route) => Response.json(await importStudioChapters((await route.params).slug, request, actor)),
  { write: true },
);
