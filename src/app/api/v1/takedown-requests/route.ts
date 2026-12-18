import { takedownInputSchema } from "@/lib/schemas/takedown";
import { withApi } from "@/server/http/with-api";
import { readJson } from "@/server/services/glossary";
import { createTakedown } from "@/server/services/takedown";

export const POST = withApi(async (request) => {
  const input = takedownInputSchema.parse(await readJson(request));
  return Response.json(await createTakedown(request, input), { status: 202 });
});
