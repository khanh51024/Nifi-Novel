import { contentStatusParamsSchema } from "@/lib/schemas/content-status";
import { requireActor } from "@/server/auth/get-actor";
import { withApi } from "@/server/http/with-api";
import { explainContentStatus } from "@/server/services/content-status";

type Route = { params: Promise<{ type: string; id: string }> };

export const GET = withApi<Route>(async (_request, { route }) => {
  const actor = await requireActor();
  const params = contentStatusParamsSchema.parse(await route.params);
  return Response.json(await explainContentStatus(actor, params), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
