import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { getCurrentAccount } from "@/server/services/account";

export const GET = withApi(async (_request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  return Response.json(await getCurrentAccount(actor));
}, { auth: true });
