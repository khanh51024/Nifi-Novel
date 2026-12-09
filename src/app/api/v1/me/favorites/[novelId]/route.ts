import { uuidSchema } from "@/lib/schemas/common";
import { favoriteInputSchema } from "@/lib/schemas/library";
import { readAccountInput } from "@/server/services/account";
import { setFavorite, withLibraryApi } from "@/server/services/library";

type Context = RouteContext<"/api/v1/me/favorites/[novelId]">;

export const PUT = withLibraryApi<Context>(async (request, actor, route) => {
  const novelId = uuidSchema.parse((await route.params).novelId);
  const input = await readAccountInput(request, favoriteInputSchema);
  await setFavorite(actor, novelId, true, input.notifyNewChapter);
  return new Response(null, { status: 204 });
});

export const DELETE = withLibraryApi<Context>(async (_request, actor, route) => {
  await setFavorite(actor, uuidSchema.parse((await route.params).novelId), false);
  return new Response(null, { status: 204 });
});
