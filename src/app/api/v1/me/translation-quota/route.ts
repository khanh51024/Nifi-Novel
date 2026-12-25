import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { getTranslationQuota } from "@/server/services/translation";

export const GET = withApi(async (_request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  return Response.json(await getTranslationQuota(actor));
}, { auth: true });
