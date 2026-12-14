import "server-only";

import { revalidateTag } from "next/cache";
import { z } from "zod";
import { studioTranslationFeedbackSchema } from "@/lib/contracts/glossary";
import {
  type FeedbackCreateInput, type FeedbackResolveInput, type ParagraphEditInput,
} from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import type { FeedbackListQuery } from "@/lib/schemas/translation";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { ApiProblem } from "@/server/http/errors";
import { filterKeywords } from "@/server/moderation/keyword-filter";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { decodeGlossaryCursor, pageByCreation, parseDatabaseResult } from "./glossary";

export async function createTranslationFeedback(
  id: string, input: FeedbackCreateInput, actor: Actor, idempotencyKey: string | null,
) {
  const data = await rpc("create_translation_feedback", {
    p_translation: id,
    p_index: input.paragraphIndex,
    p_message: input.message,
    p_idempotency_key: idempotencyKey,
  }, actor);
  return { id: parseDatabaseResult(uuidSchema, data) };
}

export async function listTranslationFeedback(novelId: string, query: FeedbackListQuery, actor: Actor) {
  const after = decodeGlossaryCursor(query.cursor);
  const data = await rpc("list_translation_feedback", {
    p_novel: novelId,
    p_status: query.status ?? null,
    p_after_at: after?.createdAt ?? null,
    p_after_id: after?.id ?? null,
    p_limit: query.limit + 1,
    p_staff_session: actor.aal === "aal2",
  }, actor);
  return pageByCreation(parseDatabaseResult(z.array(studioTranslationFeedbackSchema), data), query.limit);
}

export async function resolveTranslationFeedback(id: string, input: FeedbackResolveInput, actor: Actor) {
  await rpc("resolve_translation_feedback", {
    p_feedback: id, p_status: input.status, p_staff_session: actor.aal === "aal2",
  }, actor);
}

export async function editTranslationParagraph(id: string, index: number, input: ParagraphEditInput, actor: Actor) {
  const context = { p_translation: id, p_index: index, p_staff_session: actor.aal === "aal2" };
  await rpc("check_translation_edit", context, actor);
  const { blocked, suspicious } = await filterKeywords(input.text);
  if (blocked) throw new ApiProblem("CONTENT_BLOCKED");

  const data = await rpc("edit_translation_paragraph", {
    ...context, p_text: input.text, p_review: suspicious,
  }, actor);
  revalidateTag(CATALOG_CACHE_TAGS.chapter(parseDatabaseResult(uuidSchema, data)), { expire: 0 });
}
