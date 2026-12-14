import { feedbackCreateInputSchema } from "@/lib/contracts/translation";
import { idempotencyKeySchema, uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { createTranslationFeedback } from "@/server/services/translation-feedback";

export const POST = withApi<{ params: Promise<{ id: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const input = feedbackCreateInputSchema.parse(await readJson(request));
  const key = idempotencyKeySchema.nullable().parse(request.headers.get("Idempotency-Key"));
  return Response.json(await createTranslationFeedback(id, input, actor, key), { status: 201 });
}, { auth: true });
