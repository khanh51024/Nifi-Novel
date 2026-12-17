import { uuidSchema } from "@/lib/schemas/common";
import { commentVisibilityInputSchema } from "@/lib/schemas/moderation";
import { readJson } from "@/server/services/glossary";
import { setModCommentVisibility, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };

export const PUT = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = commentVisibilityInputSchema.parse(await readJson(request));
  await setModCommentVisibility(actor, id, input);
  return new Response(null, { status: 204 });
});
