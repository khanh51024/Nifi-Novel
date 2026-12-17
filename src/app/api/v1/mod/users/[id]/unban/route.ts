import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { readJson } from "@/server/services/glossary";
import { unbanModUser, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };
const emptyInputSchema = z.strictObject({});

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  if (request.body !== null) emptyInputSchema.parse(await readJson(request));
  await unbanModUser(actor, id);
  return new Response(null, { status: 204 });
});
