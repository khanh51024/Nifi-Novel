import { termProposeInputSchema } from "@/lib/contracts/glossary";
import { uuidSchema } from "@/lib/schemas/common";
import { termListQuerySchema } from "@/lib/schemas/glossary";
import { getActor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";
import { enforceGlossaryReadLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { listTerms, proposeTerm, readJson, readListQuery } from "@/server/services/glossary";

type Route = { params: Promise<{ id: string }> };

export const GET = withApi<Route>(async (request, { route }) => {
  const actor = await getActor();
  await enforceGlossaryReadLimit(request, actor?.userId);
  const id = uuidSchema.parse((await route.params).id);
  const query = termListQuerySchema.parse(readListQuery(request));
  const items = await listTerms(id, query, actor);
  return Response.json(items, { headers: {
    "Cache-Control": actor ? "private, no-store" : "public, s-maxage=30",
    Vary: "Cookie, Authorization",
  } });
});

export const POST = withApi<Route>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const input = termProposeInputSchema.parse(await readJson(request));
  return Response.json(await proposeTerm(id, input, actor), { status: 201 });
}, { auth: true });
