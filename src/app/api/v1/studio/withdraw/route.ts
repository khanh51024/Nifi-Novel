import { withdrawInputSchema } from "@/lib/schemas/studio";
import { readJson } from "@/server/services/glossary";
import { withdrawStudioSubmission, withStudioApi } from "@/server/services/studio-novels";

export const POST = withStudioApi(async (request, actor) => {
  const input = withdrawInputSchema.parse(await readJson(request));
  return Response.json(await withdrawStudioSubmission(input, actor));
});
