import { mfaChallengeSchema } from "@/lib/schemas/account";
import { withApi } from "@/server/http/with-api";
import { challengeTotp, readAccountInput } from "@/server/services/account";

export const POST = withApi(async (request) => {
  const { factorId } = await readAccountInput(request, mfaChallengeSchema);
  return Response.json(await challengeTotp(factorId));
}, { auth: true });
