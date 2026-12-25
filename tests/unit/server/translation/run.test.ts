import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranslationEvent } from "@/lib/contracts/translation";
import type { reserveCapacity } from "@/server/ai/capacity";
import { defaultAiConfig } from "@/server/ai/config";
import { createAiGateway, type AiStreamEvent } from "@/server/ai/gateway";
import { runTranslation } from "@/server/ai/pipeline/run";
import { abortable } from "@/server/ai/retry";
import { tokenEstimator } from "@/server/ai/token-estimate";
import { AiError, type AiCompletion, type AiProviderAdapter } from "@/server/ai/types";

vi.mock("@/server/ai/token-estimate", () => ({ tokenEstimator: { estimate: async () => 200 } }));

type Job = Parameters<typeof runTranslation>[0];
type Gateway = NonNullable<Parameters<typeof runTranslation>[1]>;
const completion: AiCompletion = { model: "fixture", inputTokens: 10, outputTokens: 12, cachedTokens: 0, finishReason: "stop" };
const translated = "Đây là đoạn văn đã được dịch sang tiếng Việt. ";

function setup(lengths = [750, 1300, 2100, 2500]) {
  const events: TranslationEvent[] = [];
  const abort = new AbortController();
  let nextIndex = 0;
  const save = vi.fn<Job["save"]>(async (block) => {
    nextIndex = Math.max(...Object.keys(block.paragraphs).map(Number)) + 1;
    return nextIndex === lengths.length ? { status: "done" } : { status: "partial", nextIndex };
  });
  const job = {
    id: "1", actor: { userId: "actor" }, existing: {}, fragments: {}, nextIndex: 0,
    sourceTitle: "Chapter One", translatedTitle: null,
    paragraphs: lengths.map((length, index) => ({ index, copy: false, text: "x".repeat(length) })),
    language: "en", match: () => [], signal: abort.signal, budgetMs: 2000,
    save, checkpoint: vi.fn<Job["checkpoint"]>().mockResolvedValue(undefined),
    fail: vi.fn<Job["fail"]>().mockResolvedValue(undefined), release: vi.fn<Job["release"]>().mockResolvedValue(undefined),
    emit: vi.fn((event: TranslationEvent) => events.push(event)),
  } satisfies Job;
  return { job, abort, events };
}

function reply(content: string) {
  return Array.from(content.matchAll(/^\[\[(title|\d+)\]\] (.+)$/gm), ([, marker, source]) => {
    const text: string = JSON.parse(source);
    return `[[${marker}]] ${translated.repeat(Math.max(1, Math.ceil(text.length / 90))).trim()}`;
  }).join("\n");
}

function gateway(wait: (index: number, signal: AbortSignal) => Promise<void>, remaining = 0.8): Gateway {
  const stream: Gateway["stream"] = async function* ({ input, onReservation, validate, signal }): AsyncGenerator<AiStreamEvent> {
    const content = input.messages[0].content;
    const index = Number(/^\[\[(\d+)\]\]/m.exec(content)?.[1]);
    onReservation?.("gemini", remaining);
    await wait(index, signal!);
    const output = reply(content);
    if (!await validate?.(output)) throw new Error("Invalid fixture reply");
    yield { type: "finish", result: { ...completion, output } };
  };
  return { stream };
}

beforeEach(() => {
  vi.stubEnv("AI_MOCK", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("translation execution", () => {
  it("includes profile context in the capacity reservation for each provider call", async () => {
    const estimate = vi.spyOn(tokenEstimator, "estimate");
    const reserve = vi.fn<typeof reserveCapacity>().mockResolvedValue({ ok: true });
    const adapter: AiProviderAdapter = {
      id: "gemini",
      async *streamText({ messages }) {
        yield reply(messages[0].content);
        return completion;
      },
      async generateObject() { throw new Error("unexpected call"); },
    };
    const simulated = createAiGateway({
      config: async () => defaultAiConfig, candidates: () => [{ adapter, model: "fixture" }], record: vi.fn(), reserve,
    });

    try {
      for (const profileContext of [undefined, "Văn phong cổ. ".repeat(100)]) {
        const { job, events } = setup([40]);
        estimate.mockImplementationOnce(async (text) => text.length).mockResolvedValueOnce(64);
        await runTranslation({ ...job, profileContext }, simulated);
        expect(events.at(-1)?.type).toBe("done");
      }
      expect(reserve).toHaveBeenCalledTimes(2);
      expect(reserve.mock.calls[1][1] - reserve.mock.calls[0][1]).toBeGreaterThan(1_000);
    } finally {
      estimate.mockRestore();
    }
  });

  it("starts two blocks above 50%, persists them in order, and emits only saved paragraphs", async () => {
    const { job, events } = setup();
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const started: number[] = [];
    const done = runTranslation(job, gateway(async (index) => {
      started.push(index);
      if (index === 1) await first.promise;
      if (index === 2) await second.promise;
    }));
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2]));
    second.resolve();
    expect(job.save).toHaveBeenCalledTimes(1);
    first.resolve();
    await done;
    expect(events.map((event) => event.type === "paragraph" ? event.index : event.type)).toEqual(["title", 0, 1, 2, 3, "done"]);
    expect(job.save.mock.invocationCallOrder[0]).toBeLessThan(job.emit.mock.invocationCallOrder[0]);
    expect(job.fail).not.toHaveBeenCalled();
  });

  it("releases the lock with partial on budget exhaustion and keeps prior progress", async () => {
    const { job, events } = setup();
    const blocked = Promise.withResolvers<void>();
    const done = runTranslation({ ...job, budgetMs: 100 }, gateway(async (index, signal) => {
      if (index > 0) await abortable(blocked.promise, signal);
    }, 0.5));
    await vi.waitFor(() => expect(job.release).toHaveBeenCalledOnce());
    await done;
    expect(job.save).toHaveBeenCalledTimes(1);
    expect(job.fail).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: "partial", translationId: "1", nextIndex: 1 });
  });

  it("saves an already completed block on disconnect and starts no further blocks", async () => {
    const { job, abort, events } = setup();
    const simulated = gateway(async () => { abort.abort(); });
    await runTranslation(job, simulated);
    expect(job.save).toHaveBeenCalledOnce();
    expect(job.release).toHaveBeenCalledOnce();
    expect(job.fail).not.toHaveBeenCalled();
    expect(events.some(({ type }) => type === "partial" || type === "error")).toBe(false);
  });

  it("checkpoints sentences and resumes them without publishing a second paragraph index", async () => {
    const { job, abort, events } = setup([0]);
    const paragraph = { index: 0, copy: false, text: "The girl walked across the road. ".repeat(180).trim() };
    let prefix: string[] = [];
    job.checkpoint.mockImplementation(async (_index, fragments) => {
      prefix = [...fragments];
      abort.abort();
    });
    const simulated = gateway(async () => {});
    await runTranslation({ ...job, paragraphs: [paragraph] }, simulated);
    expect(prefix).toHaveLength(1);
    expect(job.save).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    const resumed = setup([0]);
    await runTranslation({ ...resumed.job, paragraphs: [paragraph], fragments: { 0: prefix } }, simulated);
    expect(resumed.job.checkpoint).not.toHaveBeenCalled();
    expect(resumed.job.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      paragraphs: { 0: expect.stringContaining(prefix[0]) },
    }));
    expect(resumed.events.map(({ type }) => type)).toEqual(["title", "paragraph", "done"]);
  });

  it("falls back after invalid deltas and replaces a paragraph that was already available", async () => {
    const { job, events } = setup([40, 40]);
    const adapter = (id: AiProviderAdapter["id"], valid: boolean): AiProviderAdapter => ({
      id,
      async *streamText({ messages }) {
        yield valid ? reply(messages[0].content) : "[[1]] <b>Nội dung lỗi</b>";
        return completion;
      },
      async generateObject() { throw new Error("unexpected call"); },
    });
    const fallback = createAiGateway({
      config: async () => defaultAiConfig,
      candidates: () => [{ adapter: adapter("gemini", false), model: "first" },
        { adapter: adapter("openrouter", true), model: "second" }],
      record: vi.fn(), reserve: async () => ({ ok: true }),
    });
    await runTranslation({ ...job, existing: { 1: "Đoạn cũ" } }, fallback);
    expect(job.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ provider: "openrouter", model: "second" }));
    expect(events.map(({ type }) => type)).toEqual(["title", "paragraph", "replace", "done"]);
    expect(JSON.stringify(events)).not.toContain("Nội dung lỗi");
  });

  it.each([0, 1])("marks a failed attempt and preserves %s previously saved block(s)", async (failAt) => {
    const { job, events } = setup();
    await runTranslation(job, gateway(async (index) => {
      if (index === failAt) throw new AiError("unavailable");
    }, 0.5));
    expect(job.save).toHaveBeenCalledTimes(failAt);
    expect(job.fail).toHaveBeenCalledOnce();
    expect(job.release).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: "error", code: "AI_UNAVAILABLE", retryable: true });
  });
});
