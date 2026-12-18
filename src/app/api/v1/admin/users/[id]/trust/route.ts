import { trustLevelInputSchema } from "@/lib/schemas/admin";
import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { setUserTrust } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const PUT = withAdminApi<RouteContext<"/api/v1/admin/users/[id]/trust">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = trustLevelInputSchema.parse(await readJson(request));
  return Response.json(await setUserTrust(actor, id, input));
});
