import { z } from "zod";
import { requireActor } from "@/server/auth/get-actor";
import { withApi } from "@/server/http/with-api";
import { getRecommendations } from "@/server/services/library";

const querySchema = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20),
});

export const GET = withApi(async (request) => {
  const actor = await requireActor();
  const { limit } = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return Response.json(await getRecommendations(actor, limit), {
    headers: { "Cache-Control": "private, max-age=600", Vary: "Cookie" },
  });
});
