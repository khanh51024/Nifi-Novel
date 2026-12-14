import "server-only";

import { z } from "zod";
import { getServiceClient } from "@/server/db/service-client";
import { createGlossaryMatcher, type GlossaryMatcher } from "./matcher";

const snapshotSchema = z.object({
  fingerprint: z.string(),
  terms: z.array(z.object({
    source: z.string(), target: z.string(), aliases: z.array(z.string()),
    priority: z.int(), scope: z.enum(["novel", "genre", "global"]),
  })).nullable(),
});

const matchers = new Map<string, { fingerprint: string; matcher: GlossaryMatcher }>();

export async function loadGlossary(novelId: string, actor: string, staff: boolean, normalize: (text: string) => string) {
  const cached = matchers.get(novelId);
  const { data, error } = await getServiceClient().rpc("translation_glossary", {
    p_novel: novelId, p_actor: actor, p_staff_session: staff, p_known: cached?.fingerprint ?? null,
  });
  if (error) throw error;
  const { fingerprint, terms } = snapshotSchema.parse(data);
  if (!terms && cached?.fingerprint !== fingerprint) throw new Error("Invalid glossary snapshot");
  const matcher = terms ? createGlossaryMatcher(terms, normalize) : cached!.matcher;
  matchers.delete(novelId);
  matchers.set(novelId, { fingerprint, matcher });
  if (matchers.size > 128) {
    const oldest = matchers.keys().next().value;
    if (oldest) matchers.delete(oldest);
  }
  return matcher;
}
