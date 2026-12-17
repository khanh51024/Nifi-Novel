import { uuidSchema } from "@/lib/schemas/common";
import { replyListQuerySchema } from "@/lib/schemas/community";
import { getActor } from "@/server/auth/get-actor";
import { enforcePublicRateLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { listReplies } from "@/server/services/community";
import { readListQuery } from "@/server/services/glossary";

type Route = { params: Promise<{ id: string }> };

export const GET = withApi<Route>(async (request, { route }) => {
  await enforcePublicRateLimit(request, "community");
  const id = uuidSchema.parse((await route.params).id);
  const query = replyListQuerySchema.parse(readListQuery(request));
  return Response.json(await listReplies(id, query, await getActor()), {
    headers: { "Cache-Control": "private, no-store" },
  });
});
