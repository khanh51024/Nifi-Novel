import { genreUpdateSchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { adminGenreIdSchema, deleteGenre, saveGenre } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

type Route = RouteContext<"/api/v1/admin/genres/[id]">;

export const PATCH = withAdminApi<Route>(async (request, actor, route) => {
  const id = adminGenreIdSchema.parse((await route.params).id);
  const input = genreUpdateSchema.parse(await readJson(request));
  return Response.json(await saveGenre(actor, id, input));
});

export const DELETE = withAdminApi<Route>(async (_request, actor, route) => {
  const id = adminGenreIdSchema.parse((await route.params).id);
  await deleteGenre(actor, id);
  return new Response(null, { status: 204 });
});
