import { uuidSchema } from "@/lib/schemas/common";
import { reportDecisionInputSchema } from "@/lib/schemas/moderation";
import { readJson } from "@/server/services/glossary";
import { decideModReport, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = reportDecisionInputSchema.parse(await readJson(request));
  await decideModReport(actor, id, input);
  return new Response(null, { status: 204 });
});
