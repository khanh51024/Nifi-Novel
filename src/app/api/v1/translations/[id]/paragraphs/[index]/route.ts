import { z } from "zod";
import { paragraphEditInputSchema } from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { editTranslationParagraph } from "@/server/services/translation-feedback";

const paramsSchema = z.strictObject({
  id: uuidSchema,
  index: z.string().regex(/^\d+$/u).transform(Number).pipe(z.int32().nonnegative()),
});

export const PATCH = withApi<{ params: Promise<{ id: string; index: string }> }>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const { id, index } = paramsSchema.parse(await route.params);
  await editTranslationParagraph(id, index, paragraphEditInputSchema.parse(await readJson(request)), actor);
  return new Response(null, { status: 204 });
}, { auth: true });
