import { withAdminApi } from "@/server/auth/require-admin";
import { adminBannedTermInputSchema, adminItemIdSchema, deleteBannedTerm, saveBannedTerm } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

type Route = RouteContext<"/api/v1/admin/banned-terms/[id]">;

export const PATCH = withAdminApi<Route>(async (request, actor, route) => {
  const id = adminItemIdSchema.parse((await route.params).id);
  const input = adminBannedTermInputSchema.parse(await readJson(request));
  return Response.json(await saveBannedTerm(actor, id, input));
});

export const DELETE = withAdminApi<Route>(async (_request, actor, route) => {
  const id = adminItemIdSchema.parse((await route.params).id);
  await deleteBannedTerm(actor, id);
  return new Response(null, { status: 204 });
});
