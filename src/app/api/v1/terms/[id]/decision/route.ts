import { termDecisionInputSchema } from "@/lib/contracts/glossary";
import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { decideTerm, readJson } from "@/server/services/glossary";

export const POST = withApi<{ params: Promise<{ id: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  await decideTerm(id, termDecisionInputSchema.parse(await readJson(request)), actor);
  return new Response(null, { status: 204 });
}, { auth: true });
