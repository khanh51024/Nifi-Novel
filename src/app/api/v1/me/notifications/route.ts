import { notificationListQuerySchema } from "@/lib/schemas/notifications";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readListQuery } from "@/server/services/glossary";
import { listNotifications } from "@/server/services/notifications";

export const GET = withApi(async (request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const query = notificationListQuerySchema.parse(readListQuery(request));
  return Response.json(await listNotifications(actor, query));
}, { auth: true });
