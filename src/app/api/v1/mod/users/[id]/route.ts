import { uuidSchema } from "@/lib/schemas/common";
import { getModUser, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };

export const GET = withModerationApi<Route>(async (_request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  return Response.json(await getModUser(actor, id));
});
