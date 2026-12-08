import { signInSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { accountOk, readAccountInput, signIn } from "@/server/services/account";

export const POST = withApi(async (request) => {
  await signIn(await readAccountInput(request, signInSchema));
  return Response.json(accountOk);
});
