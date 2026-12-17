import { uuidSchema } from "@/lib/schemas/common";
import { queueDecisionInputSchema } from "@/lib/schemas/moderation";
import { readJson } from "@/server/services/glossary";
import { decideModQueue, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = queueDecisionInputSchema.parse(await readJson(request));
  await decideModQueue(actor, id, input);
  return new Response(null, { status: 204 });
});
