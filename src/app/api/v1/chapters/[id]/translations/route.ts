import { translateRequestSchema } from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { translateChapter } from "@/server/services/translation";

export const maxDuration = 300;

export const POST = withApi<RouteContext<"/api/v1/chapters/[id]/translations">>(async (request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const data: unknown = await request.json().catch(() => { throw new ApiProblem("VALIDATION_FAILED"); });
  return translateChapter(request, id, actor, translateRequestSchema.parse(data));
}, { auth: { roles: ["reader", "author", "moderator", "admin"] } });
