import { uuidSchema } from "@/lib/schemas/common";
import { takedownDecisionInputSchema } from "@/lib/schemas/takedown";
import { readJson } from "@/server/services/glossary";
import { withModerationApi } from "@/server/services/moderation";
import { decideTakedown } from "@/server/services/takedown";

type Route = { params: Promise<{ id: string }> };

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = takedownDecisionInputSchema.parse(await readJson(request));
  await decideTakedown(actor, id, input);
  return new Response(null, { status: 204 });
});
