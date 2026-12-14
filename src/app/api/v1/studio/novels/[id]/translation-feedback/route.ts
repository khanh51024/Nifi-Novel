import { uuidSchema } from "@/lib/schemas/common";
import { feedbackListQuerySchema } from "@/lib/schemas/translation";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readListQuery } from "@/server/services/glossary";
import { listTranslationFeedback } from "@/server/services/translation-feedback";

export const GET = withApi<{ params: Promise<{ id: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const query = feedbackListQuerySchema.parse(readListQuery(request));
  return Response.json(await listTranslationFeedback(id, query, actor));
}, { auth: true });
