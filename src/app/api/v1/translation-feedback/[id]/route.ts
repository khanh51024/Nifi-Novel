import { feedbackResolveInputSchema } from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { resolveTranslationFeedback } from "@/server/services/translation-feedback";

export const PATCH = withApi<{ params: Promise<{ id: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  await resolveTranslationFeedback(id, feedbackResolveInputSchema.parse(await readJson(request)), actor);
  return new Response(null, { status: 204 });
}, { auth: true });
