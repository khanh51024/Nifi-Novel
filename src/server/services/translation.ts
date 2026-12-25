import "server-only";

import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import {
  privateTranslationStateSchema, translationQuotaSchema, translationStateSchema,
  type TranslateRequest, type TranslationEvent,
} from "@/lib/contracts/translation";
import { translationProfileSchema } from "@/lib/contracts/translation-profile";
import { uuidSchema } from "@/lib/schemas/common";
import { encodeNdjson } from "@/lib/utils/ndjson";
import { splitParagraphs } from "@/lib/utils/paragraphs";
import { prepareParagraphs, sourceNormalizer } from "@/server/ai/pipeline/paragraphs";
import { runTranslation } from "@/server/ai/pipeline/run";
import type { Actor } from "@/server/auth/get-actor";
import { getServiceClient } from "@/server/db/service-client";
import { loadGlossary } from "@/server/glossary/load";
import { createGlossaryMatcher } from "@/server/glossary/matcher";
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
  profile: translationProfileSchema.optional(),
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
    if (error.code === "PT429" && (error.details === "PRIVATE_TRANSLATION_QUOTA" ||
      (name === "start_translation" && error.details !== "TRANSLATION_RATE"))) {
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

export function getPrivateTranslation(chapterId: string, actor: Actor) {
  return rpc("get_private_translation", { p_chapter: chapterId, ...viewer(actor) }, privateTranslationStateSchema.nullable());
}

export function getTranslationQuota(actor: Actor) {
  return rpc("get_translation_quota", { p_actor: actor.userId }, translationQuotaSchema);
}

export async function deletePrivateTranslation(chapterId: string, actor: Actor) {
  await rpc("delete_private_translation", { p_chapter: chapterId, p_actor: actor.userId }, z.unknown());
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

type Lease = { p_translation: string; p_lease_token: string; p_actor: string };
type Source = z.infer<typeof chapterSchema>;
type Chunk = { title: string | null; provider: string | null; model: string | null };
type Storage = {
  start: (args: Record<string, unknown>, chapter: Source) => Promise<z.infer<typeof startSchema>>;
  save: (lease: Lease, staff: boolean, paragraphs: Record<string, string>,
    segments: Record<string, string[]> | null, block: Chunk) => Promise<z.infer<typeof saveSchema>>;
  close: (lease: Lease, failed: boolean) => Promise<unknown>;
};

const sharedStorage: Storage = {
  start: (args) => rpc("start_translation", args, startSchema),
  save: (lease, staff, paragraphs, segments, block) => rpc("save_translation_chunk", {
    ...lease, p_staff_session: staff, p_paragraphs: paragraphs, p_segments: segments,
    p_title: block.title, p_provider: block.provider, p_model: block.model,
  }, saveSchema),
  close: (lease, failed) => rpc(failed ? "fail_translation" : "release_translation_lease", lease, z.unknown()),
};

const privateStartSchema = startSchema.superRefine(({ status, profile }, context) => {
  if ((status === "started" || status === "resumed") && !profile?.enabled) {
    context.addIssue({ code: "custom", path: ["profile"], message: "Missing enabled translation profile" });
  }
});

const privateStorage: Storage = {
  start: (args, chapter) => rpc("start_private_translation", { ...args, p_source_title: chapter.title }, privateStartSchema),
  save: (lease, staff, paragraphs, segments, block) => rpc("save_private_translation_chunk", {
    ...lease, p_staff_session: staff, p_paragraphs: paragraphs, p_segments: segments, p_title: block.title,
  }, saveSchema),
  close: (lease, failed) => rpc("close_private_translation_lease", { ...lease, p_failed: failed }, z.unknown()),
};

export function translateChapter(request: Request, chapterId: string, actor: Actor, input: TranslateRequest) {
  return streamChapterTranslation(request, chapterId, actor, input, sharedStorage, (chapter) => {
    revalidateTag(CATALOG_CACHE_TAGS.chapter(chapterId), { expire: 0 });
    revalidateTag(CATALOG_CACHE_TAGS.novel(chapter.novelId), { expire: 0 });
    revalidateTag(CATALOG_CACHE_TAGS.toc(chapter.novelId), { expire: 0 });
  });
}

export function translatePrivateChapter(request: Request, chapterId: string, actor: Actor, input: TranslateRequest) {
  return streamChapterTranslation(request, chapterId, actor, input, privateStorage);
}

async function streamChapterTranslation(request: Request, chapterId: string, actor: Actor, input: TranslateRequest,
  storage: Storage, onDone?: (chapter: Source) => void) {
  const deadline = Date.now() + timeBudget();
  request.signal.throwIfAborted();
  const access = viewer(actor);
  const chapter = await rpc("translation_source", { p_chapter: chapterId, ...access }, chapterSchema.nullable());
  if (!chapter) throw new ApiProblem("NOT_FOUND");
  if (chapter.language === "vi") throw new ApiProblem("VALIDATION_FAILED", { detail: "Truyện tiếng Việt không cần dịch." });
  const original = splitParagraphs(chapter.content);
  request.signal.throwIfAborted();
  const { status, state, nextIndex, leaseToken, fragments, profile } = await storage.start({
    ...access, p_chapter: chapterId, p_total_paragraphs: original.length, p_force: input.force,
    p_source_hash: chapter.sourceHash, p_translation_id: input.translationId,
  }, chapter);

  const id = state.id;
  const retryAfter = state.retryAfter ?? undefined;
  const meta: TranslationEvent = {
    type: "meta", translationId: id, status, nextIndex, totalParagraphs: state.totalParagraphs,
    stale: state.isStale, retryAfter: status === "busy" ? retryAfter : undefined,
    paragraphs: status === "started" ? undefined : state.paragraphs, title: state.title ?? undefined,
  };
  if (status === "cached" || status === "busy") {
    const events: TranslationEvent[] = status === "cached" && state.status === "done"
      ? [meta, { type: "done", translationId: id }] : [meta];
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      for (const event of events) controller.enqueue(encodeNdjson(event));
      controller.close();
    } });
    return new Response(body, { status: status === "busy" ? 202 : 200, headers: ndjsonHeaders(meta.retryAfter) });
  }

  if (!leaseToken) throw new Error("Missing translation lease");
  const lease = { p_translation: id, p_lease_token: leaseToken, p_actor: actor.userId };
  const release = () => storage.close(lease, false).then(() => undefined);
  const disconnected = new AbortController();
  const signal = AbortSignal.any([request.signal, disconnected.signal]);
  const language = chapter.language;
  const { paragraphs, title, match } = await (async () => {
    try {
      signal.throwIfAborted();
      const normalize = await sourceNormalizer(language);
      const match = profile && !profile.useSharedGlossary
        ? createGlossaryMatcher([], normalize, profile)
        : await loadGlossary(chapter.novelId, actor.userId, access.p_staff_session, normalize, profile);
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
        language, sourceTitle: title, match, profileContext: profile?.context, signal, budgetMs: deadline - Date.now(),
        emit, release, fail: () => storage.close(lease, true).then(() => undefined),
        async checkpoint(index, translated, block) {
          await storage.save(lease, access.p_staff_session, {}, { [index]: translated }, block);
        },
        async save(block) {
          const saved = await storage.save(lease, access.p_staff_session, block.paragraphs, null, block);
          if (saved.status === "done") onDone?.(chapter);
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
