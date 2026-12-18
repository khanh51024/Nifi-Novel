import "server-only";

import { authorRequestSchema, myAuthorRequestSchema } from "@/lib/contracts/takedown";
import type { AuthorRequestInput } from "@/lib/schemas/takedown";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { parseDatabaseResult } from "./glossary";

export async function createAuthorRequest(actor: Actor, input: AuthorRequestInput) {
  return parseDatabaseResult(authorRequestSchema, await rpc("submit_author_request", { p_message: input.message }, actor));
}

export async function getMyAuthorRequest(actor: Actor) {
  return parseDatabaseResult(myAuthorRequestSchema, await rpc("get_my_author_request", {}, actor));
}
