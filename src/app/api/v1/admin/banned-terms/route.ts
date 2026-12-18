import { withAdminApi } from "@/server/auth/require-admin";
import { adminBannedTermInputSchema, listBannedTerms, saveBannedTerm } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

export const GET = withAdminApi(async (_request, actor) => Response.json(await listBannedTerms(actor)));

export const POST = withAdminApi(async (request, actor) => {
  const input = adminBannedTermInputSchema.parse(await readJson(request));
  return Response.json(await saveBannedTerm(actor, null, input), { status: 201 });
});
