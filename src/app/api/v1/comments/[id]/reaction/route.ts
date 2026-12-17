import { uuidSchema } from "@/lib/schemas/common";
import { reactionInputSchema } from "@/lib/schemas/community";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { setReaction } from "@/server/services/community";
import { readJson } from "@/server/services/glossary";

type Route = { params: Promise<{ id: string }> };

export const PUT = withApi<Route>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const { reaction } = reactionInputSchema.parse(await readJson(request));
  return Response.json(await setReaction(id, reaction, actor));
}, { auth: true });

export const DELETE = withApi<Route>(async (_request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  return Response.json(await setReaction(id, null, actor));
}, { auth: true });
