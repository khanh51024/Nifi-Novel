import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defaultAiConfig, parseAiConfig } from "@/server/ai/config";
import { nextPacificMidnight, type CapacityReservation } from "@/server/ai/capacity";
import { createAiGateway, type AiStreamEvent } from "@/server/ai/gateway";
import { selectCandidates } from "@/server/ai/registry";
import { AiError, type AiProvider, type AiProviderAdapter } from "@/server/ai/types";

const input = { system: "System prompt", messages: [{ role: "user" as const, content: "[[0]] Hello\n[[1]] World" }] };
const options = { feature: "translate" as const, input, estimatedTokens: 12 };

function provider(id: AiProvider, output = "translated", model = `${id}:free`) {
  const stats = { model, inputTokens: 11, outputTokens: 7, cachedTokens: 3, finishReason: "stop" };
  const stream = vi.fn<AiProviderAdapter["streamText"]>(async function* () {
    yield output;
    return stats;
  });
  const adapter: AiProviderAdapter = {
    id, streamText: stream,
    async generateObject(request, schema) {
      return { ...stats, output: schema.parse(request.mockOutput) };
    },
  };
  return { adapter, model: stats.model, stream };
}

function setup(candidates = [provider("gemini"), provider("openrouter")]) {
  const [gemini, router] = candidates;
  const config = vi.fn(async () => defaultAiConfig);
  const select = vi.fn((feature: keyof typeof defaultAiConfig.providers, cfg: typeof defaultAiConfig) =>
    cfg.providers[feature].flatMap((id) => candidates.filter(({ adapter }) => adapter.id === id)));
  const reserve = vi.fn<(id: AiProvider, tokens: number, signal: AbortSignal) => Promise<CapacityReservation>>()
    .mockResolvedValue({ ok: true });
  const record = vi.fn();
  const wait = vi.fn(async () => {});
  let now = Date.parse("2026-12-14T07:59:00Z");
  const gateway = createAiGateway({ config, candidates: select, reserve, record, sleep: wait, now: () => now, random: () => 0 });
  return { gateway, gemini, router, config, select, reserve, record, wait, advance: (ms: number) => { now += ms; } };
}

async function collect(stream: AsyncIterable<AiStreamEvent>) {
  const events: AiStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

beforeEach(() => vi.stubEnv("AI_MOCK", ""));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("gateway routing and usage", () => {
  it("uses config order, skips a minute-limited provider, and caps output at twice the estimate", async () => {
    const backup = provider("openrouter", "backup", "group/backup:free");
    const { gateway, config, select, gemini, router, reserve, record } = setup([provider("gemini"), provider("openrouter"), backup]);
    config.mockResolvedValueOnce(parseAiConfig(new Map([["ai.providers.translate", ["openrouter", "gemini"]]])));
    reserve.mockResolvedValueOnce({ ok: false, reason: "tpm" });
    const events = await collect(gateway.stream({ ...options, input: { ...input, maxOutputTokens: 100 } }));
    expect(select).toHaveBeenCalledWith("translate", expect.objectContaining({
      providers: expect.objectContaining({ translate: ["openrouter", "gemini"] }),
    }));
    expect(reserve.mock.calls.map(([id]) => id)).toEqual(["openrouter", "gemini"]);
    expect(router.stream).not.toHaveBeenCalled();
    expect(backup.stream).not.toHaveBeenCalled();
    expect(gemini.stream).toHaveBeenCalledWith(expect.objectContaining({ maxOutputTokens: 24 }), expect.any(AbortSignal));
    expect(events.at(-1)).toMatchObject({ type: "finish", result: { model: gemini.model, output: "translated" } });
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("falls back from a Gemini 404 to Gemma with clean request options and per-model usage", async () => {
    const detail = "mock-private-provider-detail";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = { candidates: [{ content: { role: "model", parts: [{ text: "translated" }] }, finishReason: "STOP" }] };
    const translated = () => new Response(`data: ${JSON.stringify(response)}\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: 404, message: detail, status: "NOT_FOUND" } }, {
        status: 404, headers: { "x-test-detail": detail },
      }))
      .mockResolvedValueOnce(translated())
      .mockResolvedValueOnce(translated());
    vi.stubGlobal("fetch", fetch);
    const record = vi.fn();
    const gateway = createAiGateway({
      config: async () => ({
        ...defaultAiConfig,
        providers: { ...defaultAiConfig.providers, translate: ["gemini", "openrouter"] },
        breakerFailures: 1,
      }),
      candidates: (feature, config) => selectCandidates(feature, config, {
        GOOGLE_GENERATIVE_AI_API_KEY: "dummy", OPENROUTER_API_KEY: "dummy",
      }),
      reserve: async () => ({ ok: true }),
      record,
    });

    const events = await collect(gateway.stream(options));
    expect(events.at(-1)).toMatchObject({ type: "finish", result: { model: "gemma-4-31b-it", output: "translated" } });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0][0])).toContain("/models/gemini-3.5-flash-lite:");
    const [url, init] = fetch.mock.calls[1];
    expect(String(url)).toContain("/models/gemma-4-31b-it:");
    const body = JSON.parse(String(init?.body));
    expect(body).not.toHaveProperty("systemInstruction");
    expect(body.contents[0]).toEqual({ role: "user", parts: [{ text: `${input.system}\n\n` }, { text: input.messages[0].content }] });
    expect(body.generationConfig).toEqual({ maxOutputTokens: 24 });
    expect(record.mock.calls.map(([{ provider, model, status }]) => [provider, model, status])).toEqual([
      ["gemini", "gemini-3.5-flash-lite", "error"], ["gemini", "gemma-4-31b-it", "ok"],
    ]);
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userIdHash: null,
      diagnostics: { provider: "gemini", model: "gemini-3.5-flash-lite", statusCode: 404, kind: "config" },
    }));
    expect(JSON.stringify(warn.mock.calls)).not.toContain(detail);

    const next = await collect(gateway.stream(options));
    expect(next.at(-1)).toMatchObject({ result: { model: "gemini-3.5-flash-lite" } });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("honors Retry-After and opens only the 429 model's breaker after two attempts", async () => {
    const backup = provider("gemini", "backup", "gemini-backup");
    const { gateway, gemini, router, config, reserve, wait, record } = setup([provider("gemini"), provider("openrouter"), backup]);
    config.mockResolvedValue({ ...defaultAiConfig, breakerFailures: 2 });
    gemini.stream.mockImplementation(() => { throw new AiError("rate_limited", "gemini", 1_400); });
    await collect(gateway.stream(options));
    await collect(gateway.stream(options));
    expect(wait).toHaveBeenCalledExactlyOnceWith(1_400, expect.any(AbortSignal));
    expect(gemini.stream).toHaveBeenCalledTimes(2);
    expect(backup.stream).toHaveBeenCalledTimes(2);
    expect(router.stream).not.toHaveBeenCalled();
    expect(reserve.mock.calls.map(([id]) => id)).toEqual(["gemini", "gemini", "gemini", "gemini"]);
    expect(record.mock.calls.map(([{ model, status }]) => [model, status])).toEqual([
      [gemini.model, "error"], [gemini.model, "error"], [backup.model, "ok"], [backup.model, "ok"],
    ]);
  });

  it("tries the next provider when all models of the first provider fail", async () => {
    const backup = provider("gemini", "backup", "gemini-backup");
    const { gateway, gemini, router, record } = setup([provider("gemini"), provider("openrouter"), backup]);
    gemini.stream.mockImplementation(() => { throw new AiError("unavailable", "gemini"); });
    backup.stream.mockImplementation(() => { throw new AiError("unavailable", "gemini"); });
    const events = await collect(gateway.stream(options));
    expect(events.at(-1)).toMatchObject({ result: { model: router.model } });
    expect(record.mock.calls.map(([{ model }]) => model)).toEqual([
      gemini.model, gemini.model, backup.model, backup.model, router.model,
    ]);
  });

  it("skips exhausted RPD immediately until the next Pacific day", async () => {
    const backup = provider("gemini", "backup", "gemini-backup");
    const { gateway, gemini, reserve, wait, advance } = setup([provider("gemini"), provider("openrouter"), backup]);
    reserve.mockResolvedValueOnce({ ok: false, reason: "rpd" });
    await collect(gateway.stream(options));
    advance(59_999);
    await collect(gateway.stream(options));
    expect(reserve.mock.calls.map(([id]) => id)).toEqual(["gemini", "openrouter", "openrouter"]);
    expect(wait).not.toHaveBeenCalled();
    expect(gemini.stream).not.toHaveBeenCalled();
    expect(backup.stream).not.toHaveBeenCalled();
    advance(1);
    await collect(gateway.stream(options));
    expect(gemini.stream).toHaveBeenCalledTimes(1);
    expect(nextPacificMidnight(Date.parse("2026-11-01T07:00:00Z"))).toBe(Date.parse("2026-11-02T08:00:00Z"));
    expect(nextPacificMidnight(Date.parse("2026-03-08T08:00:00Z"))).toBe(Date.parse("2026-03-09T07:00:00Z"));
  });

  it("opens after consecutive failures and allows one half-open attempt after five minutes", async () => {
    const { gateway, gemini, router, config, advance } = setup();
    config.mockResolvedValue({ ...defaultAiConfig, breakerFailures: 2 });
    gemini.stream.mockImplementationOnce(() => { throw new AiError("unavailable", "gemini"); });
    gemini.stream.mockImplementationOnce(() => { throw new AiError("unavailable", "gemini"); });
    await collect(gateway.stream(options));
    advance(299_999);
    await collect(gateway.stream(options));
    expect(gemini.stream).toHaveBeenCalledTimes(2);

    advance(1);
    const probe = gateway.stream(options);
    expect(await probe.next()).toMatchObject({ value: { type: "delta" } });
    await collect(gateway.stream(options));
    expect(gemini.stream).toHaveBeenCalledTimes(3);
    expect(router.stream).toHaveBeenCalledTimes(3);
    await collect(probe);
    await collect(gateway.stream(options));
    expect(gemini.stream).toHaveBeenCalledTimes(4);
  });

  it("aborts a pending adapter and records the failed call without retry or fallback", async () => {
    const { gateway, gemini, router, reserve, record, wait } = setup();
    const controller = new AbortController();
    gemini.stream.mockImplementation(async function* (_, signal) {
      controller.abort();
      expect(signal.aborted).toBe(true);
      throw signal.reason;
    });
    await expect(collect(gateway.stream({ ...options, signal: controller.signal }))).rejects.toMatchObject({ kind: "aborted" });
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(router.stream).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ provider: "gemini", status: "error" }));
  });

  it("times out waiting for the first token and passes a canceled signal before fallback", async () => {
    vi.useFakeTimers();
    const backup = provider("gemini", "backup", "gemini-backup");
    const { gateway, gemini, router, config } = setup([provider("gemini"), provider("openrouter"), backup]);
    config.mockResolvedValue({ ...defaultAiConfig, timeouts: { firstTokenMs: 20, chunkMs: 100 } });
    gemini.stream.mockImplementation(async function* () {
      await new Promise((resolve) => setTimeout(resolve, 50));
      yield "too late";
      return { inputTokens: 0, outputTokens: 0, cachedTokens: 0, model: gemini.model, finishReason: "stop" };
    });
    const result = collect(gateway.stream(options));
    await vi.advanceTimersByTimeAsync(20);
    expect((await result).at(-1)).toMatchObject({ type: "finish", result: { model: backup.model } });
    expect(gemini.stream.mock.calls[0][1].aborted).toBe(true);
    expect(backup.stream).toHaveBeenCalledTimes(1);
    expect(router.stream).not.toHaveBeenCalled();
  });

  it("resets after an error following the first token and restarts with the next provider", async () => {
    const backup = provider("gemini", "backup", "gemini-backup");
    const { gateway, gemini, router, record, wait } = setup([provider("gemini"), provider("openrouter"), backup]);
    gemini.stream.mockImplementation(async function* () {
      yield "partial";
      throw new AiError("unavailable", "gemini");
    });
    const events = await collect(gateway.stream(options));
    expect(events).toEqual([
      { type: "delta", delta: "partial" }, { type: "reset" }, { type: "delta", delta: "translated" },
      expect.objectContaining({ type: "finish", result: expect.objectContaining({ model: router.model }) }),
    ]);
    expect(backup.stream).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
    expect(record).toHaveBeenNthCalledWith(1, expect.objectContaining({ model: gemini.model, ttftMs: 0, status: "error" }));
  });

  it("resets rejected partial text and starts a new attempt with the next provider", async () => {
    const { gateway, gemini, router, record } = setup([provider("gemini", "invalid"), provider("openrouter", "valid")]);
    const events = await collect(gateway.stream({ ...options, validate: (output) => output === "valid" }));
    expect(events).toEqual([
      { type: "delta", delta: "invalid" }, { type: "reset" }, { type: "delta", delta: "valid" },
      { type: "finish", result: { output: "valid", model: router.model, inputTokens: 11, outputTokens: 7, cachedTokens: 3, finishReason: "stop" } },
    ]);
    expect(gemini.stream).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0][0]).toMatchObject({ usage: { inputTokens: 11, cachedTokens: 3 }, status: "error" });
  });

  it("returns normalized unavailable when no provider can reserve capacity", async () => {
    const { gateway, reserve, record } = setup();
    reserve.mockResolvedValue({ ok: false, reason: "rpm" });
    await expect(collect(gateway.stream(options))).rejects.toMatchObject({ kind: "unavailable" });
    expect(record).not.toHaveBeenCalled();
  });

  it("uses only mock for local streaming and object output, with no config or quota DB calls", async () => {
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3000");
    vi.stubEnv("AI_MOCK", "fail-first");
    const { gateway, select, reserve, wait, config, record } = setup();
    const events = await collect(gateway.stream(options));
    expect(events.at(-1)).toMatchObject({ type: "finish", result: { output: "[[0]] [VI] Hello\n\n[[1]] [VI] World" } });
    expect(wait).toHaveBeenCalledTimes(1);
    expect(reserve).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(config).not.toHaveBeenCalled();
    const result = await gateway.object({ ...options, feature: "extract", mockOutput: { term: "a" } }, z.object({ term: z.string() }));
    expect(result.output).toEqual({ term: "a" });
    expect(record.mock.calls.at(-1)?.[0].usage).not.toHaveProperty("output");
  });
});
