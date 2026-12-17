import { idempotencyKeySchema } from "@/lib/schemas/common";
import { reportInputSchema } from "@/lib/schemas/community";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { createReport } from "@/server/services/community";
import { readJson } from "@/server/services/glossary";

export const POST = withApi(async (request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const key = idempotencyKeySchema.optional().parse(request.headers.get("Idempotency-Key") ?? undefined);
  const input = reportInputSchema.parse(await readJson(request));
  return Response.json(await createReport(input, actor, key), { status: 201 });
}, { auth: true });
