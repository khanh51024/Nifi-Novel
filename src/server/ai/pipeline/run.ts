import "server-only";

import type { TranslationEvent } from "@/lib/contracts/translation";
import type { GlossaryMatcher } from "@/server/glossary/matcher";
import { aiGateway } from "../gateway";
import { tokenEstimator } from "../token-estimate";
import { AiError, type AiProvider } from "../types";
import { warnSuspectedInjection } from "./injection-warning";
import { looksVietnamese, planBlocks, splitLongParagraph, type SourceLanguage, type SourceParagraph } from "./paragraphs";
import { buildPrompt, type PromptEntry, type TranslationContext } from "./prompt";
import { parseTranslation } from "./validate";

type BlockResult = {
  paragraphs: Record<string, string>;
  title: string | null;
  provider: AiProvider | null;
  model: string | null;
};
type SaveResult = { status: "done" } | { status: "partial"; nextIndex: number };

type Job = {
  actor: { userId: string };
  id: string;
  paragraphs: SourceParagraph[];
  existing: Record<string, string>;
  fragments: Record<string, string[]>;
  nextIndex: number;
  sourceTitle: string;
  translatedTitle: string | null;
  language: SourceLanguage;
  match: GlossaryMatcher;
  profileContext?: string;
  signal: AbortSignal;
  budgetMs: number;
  save: (block: BlockResult) => Promise<SaveResult>;
  checkpoint: (index: number, fragments: string[], block: BlockResult) => Promise<void>;
  fail: () => Promise<void>;
  release: () => Promise<void>;
  emit: (event: TranslationEvent) => void;
};

export async function runTranslation(job: Job, gateway: Pick<typeof aiGateway, "stream"> = aiGateway) {
  const { id, emit } = job;
  const budget = job.budgetMs <= 0 ? AbortSignal.abort() : AbortSignal.timeout(job.budgetMs);
  const stop = new AbortController();
  const signal = AbortSignal.any([budget, job.signal, stop.signal]);
  const stored = { ...job.existing };
  let title = job.translatedTitle;
  let minuteRemaining = 0;
  let nextIndex = job.nextIndex;
  let completed = false;

  async function translateBlock(block: SourceParagraph[]): Promise<BlockResult> {
    const result: BlockResult = { paragraphs: {}, title: null, provider: null, model: null };
    const context: TranslationContext[] = [];
    for (let index = block[0].index - 1; index >= 0 && context.length < 2; index--) {
      if (stored[index] !== undefined) context.unshift({ source: job.paragraphs[index].text, translation: stored[index] });
    }

    async function translate(entries: PromptEntry[]) {
      signal.throwIfAborted();
      const { input, required } = buildPrompt(entries, context.slice(-2), job.match, job.profileContext);
      const estimatedTokens = await tokenEstimator.estimate(input.messages[0].content + input.system, job.language);
      const maxOutputTokens = 2 * await tokenEstimator.estimate(entries.map(({ text }) => text).join("\n"), job.language);
      let validated: string[] | null = null;
      function validateOutput(output: string) {
        const translations = parseTranslation(output, entries, required);
        if (!translations) warnSuspectedInjection("translate", output);
        return translations;
      }
      for await (const event of gateway.stream({
        feature: "translate", actor: job.actor, input: { ...input, maxOutputTokens: Math.max(128, maxOutputTokens) },
        signal, estimatedTokens,
        onReservation(provider, remaining) {
          result.provider = provider;
          minuteRemaining = remaining;
        },
        validate(output) {
          validated = validateOutput(output);
          return validated !== null;
        },
      })) {
        // Stream deltas are provisional. Persist the fully validated block before exposing any text.
        if (event.type === "finish") {
          result.model = event.result.model;
          const translations = validated ?? validateOutput(event.result.output);
          if (translations) return translations;
        }
      }
      throw new AiError("invalid_output");
    }

    const entries: PromptEntry[] = [];
    if (!title && block[0].index === nextIndex) {
      if (!/\p{L}/u.test(job.sourceTitle) || looksVietnamese(job.sourceTitle)) result.title = job.sourceTitle;
      else entries.push({ label: "title", text: job.sourceTitle });
    }
    const long: { paragraph: SourceParagraph; parts: string[] }[] = [];
    for (const paragraph of block) {
      if (paragraph.copy) result.paragraphs[paragraph.index] = paragraph.text;
      else {
        const parts = splitLongParagraph(paragraph.text, job.language);
        if (parts.length === 1) entries.push({ label: paragraph.index, text: paragraph.text });
        else long.push({ paragraph, parts });
      }
    }
    if (entries.length) {
      const texts = await translate(entries);
      for (const [i, { label }] of entries.entries()) {
        if (label === "title") result.title = texts[i];
        else result.paragraphs[label] = texts[i];
      }
    }
    for (const { paragraph, parts } of long) {
      const translations = [...(job.fragments[paragraph.index] ?? [])];
      for (const [i, text] of translations.slice(-2).entries()) {
        const offset = Math.max(0, translations.length - 2) + i;
        context.push({ source: parts[offset], translation: text });
      }
      for (const part of parts.slice(translations.length)) {
        const [text] = await translate([{ label: paragraph.index, text: part }]);
        translations.push(text);
        context.push({ source: part, translation: text });
        if (translations.length < parts.length) await job.checkpoint(paragraph.index, translations, result);
      }
      result.paragraphs[paragraph.index] = translations.join(" ");
    }
    return result;
  }

  const blocks = planBlocks(job.paragraphs, nextIndex);
  let pending: Promise<PromiseSettledResult<BlockResult>>[] = [];
  try {
    for (let cursor = 0; cursor < blocks.length && !signal.aborted && !completed;) {
      const count = minuteRemaining > 0.5 ? 2 : 1;
      pending = blocks.slice(cursor, cursor + count).map((block) => translateBlock(block).then(
        (value) => ({ status: "fulfilled", value }), (reason: unknown) => ({ status: "rejected", reason }),
      ));
      cursor += pending.length;
      for (const task of pending) {
        const result = await task;
        if (result.status === "rejected") {
          if (signal.aborted) break;
          throw result.reason;
        }
        const saved = await job.save(result.value);
        if (result.value.title !== null) {
          title = result.value.title;
          emit({ type: "title", text: title });
        }
        for (const [key, text] of Object.entries(result.value.paragraphs)) {
          const type = stored[key] === undefined ? "paragraph" : "replace";
          stored[key] = text;
          emit({ type, index: Number(key), text });
        }
        if (saved.status === "done") {
          completed = true;
          emit({ type: "done", translationId: id });
          break;
        }
        nextIndex = saved.nextIndex;
      }
    }
    if (!completed) {
      await job.release();
      if (!job.signal.aborted) emit({ type: "partial", translationId: id, nextIndex });
    }
  } catch (error) {
    stop.abort();
    if (job.signal.aborted) {
      await job.release();
      return;
    }
    await job.fail();
    const unavailable = error instanceof AiError;
    emit({ type: "error", code: unavailable ? "AI_UNAVAILABLE" : "INTERNAL", retryable: true });
  } finally {
    stop.abort();
    await Promise.all(pending);
  }
}
