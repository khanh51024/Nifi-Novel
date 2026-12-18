import { configUpdateInputSchema } from "@/lib/schemas/admin";
import { withAdminApi } from "@/server/auth/require-admin";
import { listAdminConfig, setAdminConfig } from "@/server/services/admin-config";
import { readJson } from "@/server/services/glossary";

export const GET = withAdminApi(async (_request, actor) => Response.json(await listAdminConfig(actor)));

export const PUT = withAdminApi(async (request, actor) => {
  const input = configUpdateInputSchema.parse(await readJson(request));
  return Response.json(await setAdminConfig(actor, input));
});
