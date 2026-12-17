import { z } from "zod";
import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { unbanModUser, withModerationApi } from "@/server/services/moderation";

type Route = { params: Promise<{ id: string }> };
const emptyInputSchema = z.strictObject({});

export const POST = withModerationApi<Route>(async (request, actor, route) => {
  const id = uuidSchema.parse((await route.params).id);
  // An incoming request always has a body stream, so read it: empty and `{}` are both accepted.
  const text = await request.text();
  if (text.trim() !== "") {
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new ApiProblem("VALIDATION_FAILED"); }
    emptyInputSchema.parse(body);
  }
  await unbanModUser(actor, id);
  return new Response(null, { status: 204 });
});
