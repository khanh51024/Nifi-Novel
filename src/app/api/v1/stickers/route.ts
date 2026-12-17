import { cacheLife, cacheTag } from "next/cache";
import { enforcePublicRateLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { listStickers } from "@/server/services/community";

async function cachedStickers() {
  "use cache";
  cacheLife("minutes");
  cacheTag("stickers");
  return listStickers();
}

export const GET = withApi(async (request) => {
  await enforcePublicRateLimit(request, "community");
  return Response.json(await cachedStickers(), {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
});
