import { modTakedownQuerySchema } from "@/lib/schemas/takedown";
import { readListQuery } from "@/server/services/glossary";
import { withModerationApi } from "@/server/services/moderation";
import { listModTakedowns } from "@/server/services/takedown";

export const GET = withModerationApi(async (request, actor) => {
  const query = modTakedownQuerySchema.parse(readListQuery(request));
  return Response.json(await listModTakedowns(actor, query));
});
