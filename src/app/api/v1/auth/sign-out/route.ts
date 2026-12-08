import { withApi } from "@/server/http/with-api";
import { accountOk, signOut } from "@/server/services/account";

export const POST = withApi(async () => {
  await signOut("local");
  return Response.json(accountOk);
});
