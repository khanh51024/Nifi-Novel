import { searchQuerySchema } from "@/lib/schemas/catalog";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { searchNovels } from "@/server/services/catalog";

export const GET = withPublicCatalogApi(async (request, { includeMature }) => {
  const query = searchQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await searchNovels(query, { includeMature }));
}, { bucket: "search", variesByMaturity: true });
