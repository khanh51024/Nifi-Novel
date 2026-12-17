import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { countUnreadNotifications } from "@/server/services/notifications";

export const GET = withApi(async (_request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  return Response.json(await countUnreadNotifications(actor));
}, { auth: true });
