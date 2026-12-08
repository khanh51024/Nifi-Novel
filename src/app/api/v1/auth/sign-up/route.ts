import { signUpSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { accountOk, readAccountInput, signUp } from "@/server/services/account";

export const POST = withApi(async (request) => {
  await signUp(await readAccountInput(request, signUpSchema));
  return Response.json(accountOk);
});
