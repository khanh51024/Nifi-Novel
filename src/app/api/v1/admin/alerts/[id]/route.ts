import { acknowledgeOpsAlertInputSchema } from "@/lib/contracts/admin";
import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { readJson } from "@/server/services/glossary";
import { acknowledgeOpsAlert } from "@/server/services/ops-alerts";

export const PATCH = withAdminApi<RouteContext<"/api/v1/admin/alerts/[id]">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  acknowledgeOpsAlertInputSchema.parse(await readJson(request));
  return Response.json(await acknowledgeOpsAlert(actor, id));
});
