import { searchQuerySchema } from "@/lib/schemas/catalog";
import { novelDraftInputSchema } from "@/lib/schemas/studio";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { searchNovels } from "@/server/services/catalog";
import { readJson } from "@/server/services/glossary";
import { createStudioNovel, withStudioApi } from "@/server/services/studio-novels";

export const GET = withPublicCatalogApi(async (request, { includeMature }) => {
  const query = searchQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await searchNovels(query, { includeMature }));
}, { bucket: "search", variesByMaturity: true });

export const POST = withStudioApi(async (request, actor) => {
  const input = novelDraftInputSchema.parse(await readJson(request));
  return Response.json(await createStudioNovel(input, actor), { status: 201 });
});
