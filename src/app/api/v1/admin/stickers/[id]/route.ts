import { stickerUpdateSchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { adminItemIdSchema, deleteSticker, updateSticker } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

type Route = RouteContext<"/api/v1/admin/stickers/[id]">;

export const PATCH = withAdminApi<Route>(async (request, actor, route) => {
  const id = adminItemIdSchema.parse((await route.params).id);
  const input = stickerUpdateSchema.parse(await readJson(request));
  return Response.json(await updateSticker(actor, id, input));
});

export const DELETE = withAdminApi<Route>(async (_request, actor, route) => {
  const id = adminItemIdSchema.parse((await route.params).id);
  await deleteSticker(actor, id);
  return new Response(null, { status: 204 });
});
