import "server-only";

import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { translationStateSchema, type TranslateRequest, type TranslationEvent } from "@/lib/contracts/translation";
import { uuidSchema } from "@/lib/schemas/common";
import { encodeNdjson } from "@/lib/utils/ndjson";
import { splitParagraphs } from "@/lib/utils/paragraphs";
import { prepareParagraphs, sourceNormalizer } from "@/server/ai/pipeline/paragraphs";
import { runTranslation } from "@/server/ai/pipeline/run";
import type { Actor } from "@/server/auth/get-actor";
import { getServiceClient } from "@/server/db/service-client";
import { loadGlossary } from "@/server/glossary/load";
import { ApiProblem } from "@/server/http/errors";
import { CATALOG_CACHE_TAGS } from "./catalog";

const chapterSchema = z.object({
  novelId: uuidSchema, language: z.enum(["en", "zh", "vi"]), sourceHash: z.string(), title: z.string(), content: z.string(),
});
const startSchema = z.object({
  status: z.enum(["cached", "busy", "started", "resumed"]),
  state: translationStateSchema,
  nextIndex: z.int32().nonnegative(),
  leaseToken: uuidSchema.optional(),
  fragments: z.record(z.string().regex(/^(0|[1-9]\d*)$/), z.array(z.string())).optional(),
});
const saveSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("done") }),
  z.object({ status: z.literal("partial"), nextIndex: z.int32().nonnegative() }),
]);

function viewer(actor: Actor | null) {
  return { p_actor: actor?.userId ?? null, p_staff_session: actor?.aal === "aal2" };
}

async function rpc<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  const { data, error } = await getServiceClient().rpc(name, args);
  if (error) {
    if (error.code === "PT429" && error.details === "AI_DAILY_BUDGET") {
      throw new ApiProblem("AI_UNAVAILABLE", { detail: "Dịch AI đã hết ngân sách hôm nay. Vui lòng thử lại vào ngày mai." });
    }
    if (error.code === "PT429" && name === "start_translation" && error.details !== "TRANSLATION_RATE") {
      throw new ApiProblem("QUOTA_EXCEEDED", { detail: "Bạn đã dùng hết hạn mức dịch hôm nay. Hạn mức làm mới lúc 00:00 giờ Việt Nam." });
    }
    throw error;
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("Invalid translation RPC response");
  return parsed.data;
}

export async function getTranslation(id: string, actor: Actor | null) {
  const state = await rpc("translation_state", { p_translation: id, ...viewer(actor) }, translationStateSchema.nullable());
  if (!state) throw new ApiProblem("NOT_FOUND");
  return state;
}

function ndjsonHeaders(retryAfter?: number) {
  const headers = new Headers({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store" });
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return headers;
}

const defaultBudgetMs = 90_000;

function timeBudget() {
  const value = Number(process.env.TRANSLATION_TIME_BUDGET_MS);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(270_000, value) : defaultBudgetMs;
}

export async function translateChapter(request: Request, chapterId: string, actor: Actor, input: TranslateRequest) {
  const deadline = Date.now() + timeBudget();
  request.signal.throwIfAborted();
  const access = viewer(actor);
  const chapter = await rpc("translation_source", { p_chapter: chapterId, ...access }, chapterSchema.nullable());
  if (!chapter) throw new ApiProblem("NOT_FOUND");
  if (chapter.language === "vi") throw new ApiProblem("VALIDATION_FAILED", { detail: "Truyện tiếng Việt không cần dịch." });
  const original = splitParagraphs(chapter.content);
  request.signal.throwIfAborted();
  const { status, state, nextIndex, leaseToken, fragments } = await rpc("start_translation", {
    ...access, p_chapter: chapterId, p_total_paragraphs: original.length, p_force: input.force,
    p_source_hash: chapter.sourceHash, p_translation_id: input.translationId,
  }, startSchema);

  const id = state.id;
  const retryAfter = state.retryAfter ?? undefined;
  const meta: TranslationEvent = {
    type: "meta", translationId: id, status, nextIndex, totalParagraphs: state.totalParagraphs,
    stale: state.isStale, retryAfter: status === "busy" ? retryAfter : undefined,
    paragraphs: status === "started" ? undefined : state.paragraphs, title: state.title ?? undefined,
  };
  if (status === "cached" || status === "busy") {
    const events: TranslationEvent[] = status === "cached" ? [meta, { type: "done", translationId: id }] : [meta];
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      for (const event of events) controller.enqueue(encodeNdjson(event));
      controller.close();
    } });
    return new Response(body, { status: status === "busy" ? 202 : 200, headers: ndjsonHeaders(meta.retryAfter) });
  }

  if (!leaseToken) throw new Error("Missing translation lease");
  const lease = { p_translation: id, p_lease_token: leaseToken, p_actor: actor.userId };
  const save = (paragraphs: Record<string, string>, segments: Record<string, string[]> | null,
    block: { title: string | null; provider: string | null; model: string | null }) => rpc("save_translation_chunk", {
    ...lease, p_staff_session: access.p_staff_session, p_paragraphs: paragraphs, p_segments: segments,
    p_title: block.title, p_provider: block.provider, p_model: block.model,
  }, saveSchema);
  const release = () => rpc("release_translation_lease", lease, z.unknown()).then(() => undefined);
  const disconnected = new AbortController();
  const signal = AbortSignal.any([request.signal, disconnected.signal]);
  const language = chapter.language;
  const { paragraphs, title, match } = await (async () => {
    try {
      signal.throwIfAborted();
      const normalize = await sourceNormalizer(language);
      const match = await loadGlossary(chapter.novelId, actor.userId, access.p_staff_session, normalize);
      return { paragraphs: prepareParagraphs(original, normalize), title: normalize(chapter.title), match };
    } catch (error) {
      await release();
      throw error;
    }
  })();
  let finished: Promise<void> = Promise.resolve();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: TranslationEvent) => {
        if (!signal.aborted) controller.enqueue(encodeNdjson(event));
      };
      emit(meta);
      if (state.title !== null) emit({ type: "title", text: state.title });
      finished = runTranslation({
        id, actor, paragraphs, existing: state.paragraphs, fragments: fragments ?? {}, nextIndex, translatedTitle: state.title,
        language, sourceTitle: title, match, signal, budgetMs: deadline - Date.now(),
        emit, release, fail: () => rpc("fail_translation", lease, z.unknown()).then(() => undefined),
        async checkpoint(index, translated, block) {
          await save({}, { [index]: translated }, block);
        },
        async save(block) {
          const saved = await save(block.paragraphs, null, block);
          if (saved.status === "done") {
            revalidateTag(CATALOG_CACHE_TAGS.chapter(chapterId), { expire: 0 });
            revalidateTag(CATALOG_CACHE_TAGS.novel(chapter.novelId), { expire: 0 });
            revalidateTag(CATALOG_CACHE_TAGS.toc(chapter.novelId), { expire: 0 });
          }
          return saved;
        },
      }).catch(() => {
        console.error("Translation stream failed", { code: "INTERNAL" });
        emit({ type: "error", code: "INTERNAL", retryable: true });
      }).finally(() => {
        if (!disconnected.signal.aborted) controller.close();
      });
    },
    cancel() { disconnected.abort(); },
  });
  // Keep the in-flight save/release alive when the response gets cancelled.
  after(() => finished);
  return new Response(stream, { headers: ndjsonHeaders() });
}
