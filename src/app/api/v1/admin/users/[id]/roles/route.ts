import { roleChangeInputSchema } from "@/lib/schemas/admin";
import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { setUserRole } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const PUT = withAdminApi<RouteContext<"/api/v1/admin/users/[id]/roles">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = roleChangeInputSchema.parse(await readJson(request));
  return Response.json(await setUserRole(actor, id, input));
});
