import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { deleteTerm } from "@/server/services/glossary";

export const DELETE = withApi<{ params: Promise<{ id: string }> }>(async (_request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  await deleteTerm(uuidSchema.parse((await route.params).id), actor);
  return new Response(null, { status: 204 });
}, { auth: true });
