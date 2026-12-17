import { uuidSchema } from "@/lib/schemas/common";
import { appealInputSchema } from "@/lib/schemas/moderation";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { appealModeration } from "@/server/services/moderation";

type Route = { params: Promise<{ queueId: string }> };

export const POST = withApi<Route>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).queueId);
  const input = appealInputSchema.parse(await readJson(request));
  return Response.json(await appealModeration(actor, id, input), { status: 201 });
}, { auth: true });
