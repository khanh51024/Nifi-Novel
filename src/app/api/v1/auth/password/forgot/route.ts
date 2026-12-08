import { forgotPasswordSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { accountOk, readAccountInput, forgotPassword } from "@/server/services/account";

export const POST = withApi(async (request) => {
  await forgotPassword(await readAccountInput(request, forgotPasswordSchema));
  return Response.json(accountOk);
});
