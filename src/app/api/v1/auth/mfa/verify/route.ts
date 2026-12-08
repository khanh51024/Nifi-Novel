import type { MfaVerifyResponse } from "@/lib/contracts/account";
import { mfaVerifySchema } from "@/lib/schemas/account";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { readAccountInput, verifyTotp } from "@/server/services/account";

export const POST = withApi(async (request, { actor }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  await verifyTotp(actor, await readAccountInput(request, mfaVerifySchema));
  return Response.json({ aal: "aal2" } satisfies MfaVerifyResponse);
}, { auth: true });
