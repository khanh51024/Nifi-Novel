import { z } from "zod";
import { modReportQuerySchema } from "@/lib/schemas/moderation";
import { readListQuery } from "@/server/services/glossary";
import { listModReports, withModerationApi } from "@/server/services/moderation";

const querySchema = z.strictObject(modReportQuerySchema.shape);

export const GET = withModerationApi(async (request, actor) => {
  const query = querySchema.parse(readListQuery(request));
  return Response.json(await listModReports(actor, query));
});
