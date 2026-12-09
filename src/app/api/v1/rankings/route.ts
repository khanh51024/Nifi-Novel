import { rankingQuerySchema } from "@/lib/schemas/catalog";
import { withPublicCatalogApi } from "@/server/http/rate-limit";
import { getRankings } from "@/server/services/catalog";

export const GET = withPublicCatalogApi(async (request, { includeMature }) => {
  const { type, limit } = rankingQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await getRankings(type, limit, { includeMature }));
}, { variesByMaturity: true });
