import { authorRequestDecisionInputSchema } from "@/lib/schemas/admin";
import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { decideAuthorRequest } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const POST = withAdminApi<RouteContext<"/api/v1/admin/author-requests/[id]/decision">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = authorRequestDecisionInputSchema.parse(await readJson(request));
  await decideAuthorRequest(actor, id, input);
  return new Response(null, { status: 204 });
});
