import { resetPasswordSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { accountOk, readAccountInput, resetPassword } from "@/server/services/account";

export const POST = withApi(async (request) => {
  await resetPassword(await readAccountInput(request, resetPasswordSchema));
  return Response.json(accountOk);
});
