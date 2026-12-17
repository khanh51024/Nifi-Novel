import { uuidSchema } from "@/lib/schemas/common";
import { banInputSchema } from "@/lib/schemas/moderation";
import { readJson } from "@/server/services/glossary";
import { banModUser, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = banInputSchema.parse(await readJson(request));
  await banModUser(actor, id, input);
  return new Response(null, { status: 204 });
});
