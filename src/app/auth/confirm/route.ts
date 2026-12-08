import { accountPaths } from "@/lib/contracts/account";
import { emailConfirmationSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import {
  accountDestination, accountRedirect, authLinkError, confirmAccountEmail, recoveryRedirect,
} from "@/server/services/account";

export const GET = withApi(async (request) => {
  const params = request.nextUrl.searchParams;
  const input = emailConfirmationSchema.safeParse({ tokenHash: params.get("token_hash"), type: params.get("type") });
  if (!input.success) return authLinkError();

  const { tokenHash, type } = input.data;
  if (type === "recovery") return recoveryRedirect(tokenHash);
  if (!(await confirmAccountEmail(tokenHash, type))) return authLinkError();

  const destination = accountDestination(accountPaths.signIn);
  const next = accountDestination(params.get("next"));
  destination.searchParams.set("next", next.pathname + next.search + next.hash);
  return accountRedirect(destination);
});
