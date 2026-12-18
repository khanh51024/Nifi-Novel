import { adminUserQuerySchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { listAdminUsers } from "@/server/services/admin-users";
import { readListQuery } from "@/server/services/glossary";

export const GET = withAdminApi(async (request, actor) => {
  const query = adminUserQuerySchema.parse(readListQuery(request));
  return Response.json(await listAdminUsers(actor, query));
});
