import { oauthProviderSchema } from "@/lib/schemas/account";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { startGoogleOAuth } from "@/server/services/account";

export const GET = withApi<{ params: Promise<{ provider: string }> }>(async (request, { route }) => {
  const provider = oauthProviderSchema.safeParse((await route.params).provider);
  if (!provider.success) throw new ApiProblem("NOT_FOUND");
  return startGoogleOAuth(request.nextUrl.searchParams.get("next"));
});
