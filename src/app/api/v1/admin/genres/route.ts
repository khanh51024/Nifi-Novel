import { genreInputSchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { listAdminGenres, saveGenre } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

export const GET = withAdminApi(async (_request, actor) => Response.json(await listAdminGenres(actor)));

export const POST = withAdminApi(async (request, actor) => {
  const input = genreInputSchema.parse(await readJson(request));
  return Response.json(await saveGenre(actor, null, input), { status: 201 });
});
