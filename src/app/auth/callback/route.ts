import { authCodeSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { accountDestination, accountRedirect, authLinkError, exchangeAccountCode } from "@/server/services/account";

export const GET = withApi(async (request) => {
  const params = request.nextUrl.searchParams;
  const code = authCodeSchema.safeParse(params.get("code"));
  if (!code.success || !(await exchangeAccountCode(code.data))) return authLinkError();
  return accountRedirect(accountDestination(params.get("next")));
});
