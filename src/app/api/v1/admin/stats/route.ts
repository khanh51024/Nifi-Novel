import { adminStatsQuerySchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { getAdminStats } from "@/server/services/admin-stats";
import { readListQuery } from "@/server/services/glossary";

export const GET = withAdminApi(async (request, actor) => {
  const query = adminStatsQuerySchema.parse(readListQuery(request));
  return Response.json(await getAdminStats(actor, query));
});
