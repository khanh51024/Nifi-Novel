import { featuredInputSchema } from "@/lib/schemas/admin";
import { uuidSchema } from "@/lib/schemas/common";
import { withAdminApi } from "@/server/auth/require-admin";
import { setNovelFeatured } from "@/server/services/admin-users";
import { readJson } from "@/server/services/glossary";

export const PUT = withAdminApi<RouteContext<"/api/v1/admin/novels/[id]/featured">>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  const input = featuredInputSchema.parse(await readJson(request));
  await setNovelFeatured(actor, id, input);
  return new Response(null, { status: 204 });
});
