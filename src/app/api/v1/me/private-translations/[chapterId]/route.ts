import { translateRequestSchema } from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import type { Actor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readAccountInput } from "@/server/services/account";
import { deletePrivateTranslation, getPrivateTranslation, translatePrivateChapter } from "@/server/services/translation";

export const maxDuration = 300;

function withPrivateTranslationApi(handler: (request: Request, actor: Actor, chapterId: string) => Promise<Response>) {
  return withApi<RouteContext<"/api/v1/me/private-translations/[chapterId]">>(async (request, { actor, route }) => {
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    return handler(request, actor, uuidSchema.parse((await route.params).chapterId));
  }, { auth: true });
}

export const GET = withPrivateTranslationApi(async (_request, actor, chapterId) =>
  Response.json(await getPrivateTranslation(chapterId, actor)));

export const POST = withPrivateTranslationApi(async (request, actor, chapterId) =>
  translatePrivateChapter(request, chapterId, actor, await readAccountInput(request, translateRequestSchema)));

export const DELETE = withPrivateTranslationApi(async (_request, actor, chapterId) => {
  await deletePrivateTranslation(chapterId, actor);
  return new Response(null, { status: 204 });
});
