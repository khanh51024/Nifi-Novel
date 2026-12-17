import { z } from "zod";
import { queueQuerySchema } from "@/lib/schemas/moderation";
import { readListQuery } from "@/server/services/glossary";
import { listModQueue, withModerationApi } from "@/server/services/moderation";

const querySchema = z.strictObject(queueQuerySchema.shape);

export const GET = withModerationApi(async (request, actor) => {
  const query = querySchema.parse(readListQuery(request));
  return Response.json(await listModQueue(actor, query));
});
