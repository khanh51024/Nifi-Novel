import { uuidSchema } from "@/lib/schemas/common";
import { getActor } from "@/server/auth/get-actor";
import { enforcePublicRateLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { getTranslation } from "@/server/services/translation";

export const GET = withApi<RouteContext<"/api/v1/translations/[id]">>(async (request, { route }) => {
  await enforcePublicRateLimit(request, "catalog");
  const id = uuidSchema.parse((await route.params).id);
  return Response.json(await getTranslation(id, await getActor()), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
