import { translationProfileInputSchema } from "@/lib/contracts/translation-profile";
import { uuidSchema } from "@/lib/schemas/common";
import type { Actor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readAccountInput } from "@/server/services/account";
import { deleteTranslationProfile, getTranslationProfile, putTranslationProfile } from "@/server/services/translation-profile";

function withProfileApi(handler: (request: Request, actor: Actor, novelId: string) => Promise<Response>) {
  return withApi<RouteContext<"/api/v1/me/translation-profiles/[novelId]">>(async (request, { actor, route }) => {
    if (!actor) throw new ApiProblem("UNAUTHENTICATED");
    const novelId = uuidSchema.parse((await route.params).novelId);
    return handler(request, actor, novelId);
  }, { auth: true });
}

export const GET = withProfileApi(async (_request, actor, novelId) =>
  Response.json(await getTranslationProfile(actor, novelId)));

export const PUT = withProfileApi(async (request, actor, novelId) => {
  const input = await readAccountInput(request, translationProfileInputSchema);
  return Response.json(await putTranslationProfile(actor, novelId, input));
});

export const DELETE = withProfileApi(async (_request, actor, novelId) => {
  await deleteTranslationProfile(actor, novelId);
  return new Response(null, { status: 204 });
});
