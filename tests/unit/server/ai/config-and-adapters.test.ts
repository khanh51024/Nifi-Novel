import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createGeminiAdapter } from "@/server/ai/adapters/gemini";
import { createMockAdapter } from "@/server/ai/adapters/mock";
import { createOpenRouterAdapter } from "@/server/ai/adapters/openrouter";
import { createSdkAdapter } from "@/server/ai/adapters/sdk";
import { defaultAiConfig, parseAiConfig } from "@/server/ai/config";
import { getMockMode, selectCandidates } from "@/server/ai/registry";
import { createTokenEstimator } from "@/server/ai/token-estimate";
import { AiError, type AiRequest } from "@/server/ai/types";

const request: AiRequest = {
  model: "mock", system: "Translate the input", messages: [{ role: "user", content: "[[0]] Hello\n[[1]] World" }],
  maxOutputTokens: 50, timeoutMs: 5_000,
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("provider configuration", () => {
  it("preserves provider order and reads allowlists and limits by feature and provider", () => {
    const config = parseAiConfig(new Map<string, unknown>([
      ["ai.providers.extract", ["openrouter", "gemini", "openrouter", "unknown"]],
      ["ai.models.openrouter", { extract: ["group/paid", "group/free:free"] }],
      ["ai.limits.openrouter", { rpm: 9, tpm: 20, rpd: 30 }],
    ]));
    expect(config.models.openrouter.extract).toEqual(["group/free:free"]);
    expect(config.limits.openrouter).toEqual({ rpm: 9, tpm: 20, rpd: 30 });
    const candidates = selectCandidates("extract", config, { OPENROUTER_API_KEY: "dummy", GOOGLE_GENERATIVE_AI_API_KEY: "dummy" });
    expect(candidates.map(({ adapter, model }) => [adapter.id, model])).toEqual([
      ["openrouter", "group/free:free"], ["gemini", "gemini-3.1-flash-lite"], ["gemini", "gemini-3.5-flash-lite"],
    ]);
  });

  it("keeps up to three distinct allowed models per provider in order", () => {
    const config = {
      ...defaultAiConfig,
      providers: { ...defaultAiConfig.providers, translate: ["openrouter", "gemini", "openrouter"] as const },
      models: {
        ...defaultAiConfig.models,
        openrouter: {
          ...defaultAiConfig.models.openrouter,
          translate: ["group/paid", "group/one:free", "group/one:free", "bad name:free",
            "group/two:free", "group/three:free", "group/four:free"],
        },
      },
    };
    const candidates = selectCandidates("translate", config, { OPENROUTER_API_KEY: "dummy", GOOGLE_GENERATIVE_AI_API_KEY: "dummy" });
    expect(candidates.map(({ adapter, model }) => [adapter.id, model])).toEqual([
      ["openrouter", "group/one:free"], ["openrouter", "group/two:free"], ["openrouter", "group/three:free"],
      ["gemini", "gemini-3.5-flash-lite"], ["gemini", "gemma-4-31b-it"], ["gemini", "gemini-3.1-flash-lite"],
    ]);
  });

  it("skips missing keys and logs the unavailable Grok adapter once", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(selectCandidates("translate", defaultAiConfig, {})).toEqual([]);
    const candidates = selectCandidates("translate", defaultAiConfig, { OPENROUTER_API_KEY: "dummy", XAI_API_KEY: "dummy" });
    expect(candidates.map(({ adapter }) => adapter.id)).toEqual(["openrouter"]);
    expect(info).toHaveBeenCalledExactlyOnceWith({ provider: "grok", status: "skipped", code: "AI_ADAPTER_UNAVAILABLE" });
  });

  it("ignores mock outside the cookie-compatible loopback origin", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(getMockMode({ AI_MOCK: "1", APP_ORIGIN: "https://example.invalid" })).toBeUndefined();
    expect(getMockMode({ AI_MOCK: "1", APP_ORIGIN: "http://localhost.evil" })).toBeUndefined();
    expect(getMockMode({ AI_MOCK: "1", APP_ORIGIN: "https://localhost" })).toBeUndefined();
    expect(getMockMode({ AI_MOCK: "slow", APP_ORIGIN: "http://localhost:3100" })).toBe("slow");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("adapters without external network calls", () => {
  it.each([
    ["gemini-2.5-flash", { thinkingBudget: 0, includeThoughts: false }],
    ["gemini-2.5-pro", { thinkingBudget: 128, includeThoughts: false }],
    ["gemini-3-flash-preview", { thinkingLevel: "minimal", includeThoughts: false }],
    ["gemini-3.1-pro-preview", { thinkingLevel: "low", includeThoughts: false }],
  ])("chooses the lowest thinking setting for %s and parses structured output", async (model, thinkingConfig) => {
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).generationConfig).toMatchObject({ thinkingConfig });
      return Response.json({
        candidates: [{ content: { role: "model", parts: [{ text: '{"term":"test"}' }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 14, candidatesTokenCount: 6, totalTokenCount: 20, cachedContentTokenCount: 2 },
      });
    });
    vi.stubGlobal("fetch", fetch);
    const adapter = createGeminiAdapter("dummy");
    const result = await adapter.generateObject({ ...request, model }, z.object({ term: z.string() }), new AbortController().signal);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ model, output: { term: "test" }, inputTokens: 14, outputTokens: 6, cachedTokens: 2 });
  });

  it("rejects paid OpenRouter IDs before invoking fetch", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const adapter = createOpenRouterAdapter("dummy");
    const events = adapter.streamText({ ...request, model: "group/paid" }, new AbortController().signal);
    await expect(events.next()).rejects.toMatchObject({ kind: "config", provider: "openrouter" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("normalizes an OpenRouter 429 and preserves Retry-After", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn(async () => Response.json({ error: { message: "mock 429", code: 429 } }, {
      status: 429, headers: { "Retry-After": "2" },
    }));
    vi.stubGlobal("fetch", fetch);
    const events = createOpenRouterAdapter("dummy").streamText({ ...request, model: "group/model:free" }, new AbortController().signal);
    await expect(events.next()).rejects.toMatchObject({ kind: "rate_limited", provider: "openrouter", retryAfterMs: 2_000 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userIdHash: null,
      diagnostics: { provider: "openrouter", model: "group/model:free", statusCode: 429, kind: "rate_limited" },
    }));
  });

  it("rejects structured Gemma requests before invoking fetch", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const model = "gemma-4-31b-it";
    await expect(createGeminiAdapter("dummy").generateObject({ ...request, model }, z.string(), new AbortController().signal))
      .rejects.toMatchObject({ kind: "config", provider: "gemini" });
    expect(fetch).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userIdHash: null,
      diagnostics: { provider: "gemini", model, statusCode: null, kind: "config" },
    }));
  });

  it.each([
    ["timeout", new DOMException("mock-private-detail", "TimeoutError")],
    ["invalid_output", new AiError("invalid_output")],
    ["unavailable", new Error("mock-private-detail")],
  ])("logs only metadata for a non-HTTP error normalized to %s", async (kind, error) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const adapter = createSdkAdapter("gemini", () => { throw error; });
    await expect(adapter.streamText(request, new AbortController().signal).next()).rejects.toMatchObject({ kind });
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userIdHash: null,
      diagnostics: { provider: "gemini", model: request.model, statusCode: null, kind },
    }));
  });

  it("logs a gateway timeout and stays silent for a canceled request", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const adapter = createGeminiAdapter("dummy");
    await expect(adapter.streamText(request, AbortSignal.abort()).next()).rejects.toMatchObject({ kind: "aborted" });
    expect(warn).not.toHaveBeenCalled();
    await expect(adapter.streamText(request, AbortSignal.abort(new AiError("timeout"))).next())
      .rejects.toMatchObject({ kind: "timeout" });
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userIdHash: null,
      diagnostics: { provider: "gemini", model: request.model, statusCode: null, kind: "timeout" },
    }));
  });

  it("returns a deterministic mock rate limit", async () => {
    const events = createMockAdapter("rate-limit").streamText(request, new AbortController().signal);
    await expect(events.next()).rejects.toMatchObject({ kind: "rate_limited", retryAfterMs: 1_000 });
  });
});

it("estimates by language and updates a moving ratio from observed tokens", async () => {
  const estimator = createTokenEstimator(async () => ({ en: 4, zh: 2, vi: 3 }));
  expect(await estimator.estimate("𠮷中文文", "zh")).toBe(2);
  expect(await estimator.estimate("abcdefgh", "en")).toBe(2);
  await estimator.observe("en", 80, 40);
  expect(await estimator.estimate("abcdefgh", "en")).toBe(3);
  expect(await estimator.estimate("𠮷中文文", "zh")).toBe(2);
});
