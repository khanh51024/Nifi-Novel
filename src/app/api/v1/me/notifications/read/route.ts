import { markReadInputSchema } from "@/lib/schemas/notifications";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { markNotificationsRead } from "@/server/services/notifications";

export const POST = withApi(async (request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const input = markReadInputSchema.parse(await readJson(request));
  return Response.json(await markNotificationsRead(actor, input));
}, { auth: true });
