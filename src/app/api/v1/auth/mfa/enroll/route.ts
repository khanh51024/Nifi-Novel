import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { enrollTotp } from "@/server/services/account";

export const POST = withApi(async (_request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  return Response.json(await enrollTotp(actor));
}, { auth: true });
