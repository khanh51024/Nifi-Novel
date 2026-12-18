import { authorRequestQuerySchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { listAdminAuthorRequests } from "@/server/services/admin-users";
import { readListQuery } from "@/server/services/glossary";

export const GET = withAdminApi(async (request, actor) => {
  const query = authorRequestQuerySchema.parse(readListQuery(request));
  return Response.json(await listAdminAuthorRequests(actor, query));
});
