import { studioNovelListQuerySchema } from "@/lib/schemas/studio";
import { readListQuery } from "@/server/services/glossary";
import { listStudioNovels, withStudioApi } from "@/server/services/studio-novels";

export const GET = withStudioApi(async (request, actor) => {
  const query = studioNovelListQuerySchema.parse(readListQuery(request));
  return Response.json(await listStudioNovels(query, actor));
});
