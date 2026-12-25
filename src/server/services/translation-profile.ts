import "server-only";

import { translationProfileSchema, type translationProfileInputSchema } from "@/lib/contracts/translation-profile";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import type { z } from "zod";

function profileArgs(actor: Actor, novelId: string) {
  return { p_novel: novelId, p_staff_session: actor.aal === "aal2" };
}

function parseProfile(data: unknown) {
  const profile = translationProfileSchema.safeParse(data);
  if (!profile.success) throw new Error("Invalid translation profile RPC response");
  return profile.data;
}

export async function getTranslationProfile(actor: Actor, novelId: string) {
  const data = await rpc("get_translation_profile", profileArgs(actor, novelId), actor);
  return data === null ? null : parseProfile(data);
}

export async function putTranslationProfile(actor: Actor, novelId: string, input: z.output<typeof translationProfileInputSchema>) {
  const data = await rpc("put_translation_profile", {
    ...profileArgs(actor, novelId),
    p_version: input.version,
    p_context: input.context,
    p_enabled: input.enabled,
    p_use_shared_glossary: input.useSharedGlossary,
    p_terms: input.terms,
  }, actor);
  return parseProfile(data);
}

export async function deleteTranslationProfile(actor: Actor, novelId: string) {
  await rpc("delete_translation_profile", profileArgs(actor, novelId), actor);
}
