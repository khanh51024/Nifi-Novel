import { getActor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { accountOk, signOut } from "@/server/services/account";

export const POST = withApi(async () => {
  // A banned account should still be able to clear its verified session.
  if (!await getActor()) throw new ApiProblem("UNAUTHENTICATED");
  await signOut("local");
  return Response.json(accountOk);
});
