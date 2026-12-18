import { authorRequestInputSchema } from "@/lib/schemas/takedown";
import { withApi } from "@/server/http/with-api";
import { createAuthorRequest, getMyAuthorRequest } from "@/server/services/author-requests";
import { readJson } from "@/server/services/glossary";

export const GET = withApi(async (_request, { actor }) => {
  return Response.json(await getMyAuthorRequest(actor!));
}, { auth: true });

export const POST = withApi(async (request, { actor }) => {
  const input = authorRequestInputSchema.parse(await readJson(request));
  return Response.json(await createAuthorRequest(actor!, input), { status: 201 });
}, { auth: true });
