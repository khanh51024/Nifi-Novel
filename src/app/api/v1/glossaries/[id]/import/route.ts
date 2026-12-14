import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { importTerms } from "@/server/services/glossary";

export const POST = withApi<{ params: Promise<{ id: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  return Response.json(await importTerms(id, request, actor));
}, { auth: true });
