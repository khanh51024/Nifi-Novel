import { opsAlertsQuerySchema } from "@/lib/contracts/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { readListQuery } from "@/server/services/glossary";
import { listOpsAlerts } from "@/server/services/ops-alerts";

export const GET = withAdminApi(async (request, actor) => {
  const query = opsAlertsQuerySchema.parse(readListQuery(request));
  return Response.json(await listOpsAlerts(actor, query));
});
