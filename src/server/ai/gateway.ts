import "server-only";

import type { z } from "zod";
import { nextPacificMidnight, reserveCapacity } from "./capacity";
import { CircuitBreaker } from "./circuit-breaker";
import { defaultAiConfig, getAiConfig, type AiConfig } from "./config";
import { createMockCandidate, getMockMode, selectCandidates, type AiCandidate } from "./registry";
import { abortable, retryDelay, sleep, throwIfAborted } from "./retry";
import { AiError, imageParts, tokensPerImage, type AiCompletion, type AiContent, type AiFeature, type AiInput, type AiProvider, type AiProviderAdapter,
  type AiRequest, type AiResult } from "./types";
import { recordAiUsage, type UsageEntry } from "./usage";

type GatewayRequest<T, Content extends AiContent = AiContent> = {
  feature: AiFeature;
  actor?: { userId: string } | null;
  input: AiInput<Content>;
  estimatedTokens: number;
  signal?: AbortSignal;
  validate?: (output: T) => boolean | Promise<boolean>;
  onReservation?: (provider: AiProvider, minuteRemaining: number) => void;
};

type StreamUpdate = { type: "delta"; delta: string } | { type: "reset" };
export type AiStreamEvent = StreamUpdate | { type: "finish"; result: AiResult<string> };

type Operation<T, Content extends AiContent> = {
  text: (output: string) => T;
  stream: (adapter: AiProviderAdapter, request: AiRequest<Content>, signal: AbortSignal) => AsyncGenerator<string, AiCompletion, void>;
} | {
  object: (adapter: AiProviderAdapter, request: AiRequest<AiContent>, signal: AbortSignal) => Promise<AiResult<T>>;
};

type GatewayDependencies = {
  config: () => Promise<AiConfig>;
  candidates: (feature: AiFeature, config: AiConfig, requireVision?: boolean) => AiCandidate[];
  reserve: typeof reserveCapacity;
  record: typeof recordAiUsage;
  now: () => number;
  random: () => number;
  sleep: typeof sleep;
};

const dependencies: GatewayDependencies = {
  config: getAiConfig,
  candidates: (feature, config, requireVision) => selectCandidates(feature, config, process.env, requireVision),
  reserve: reserveCapacity, record: recordAiUsage,
  now: Date.now, random: Math.random, sleep,
};
const maxAttempts = 2;

export function createAiGateway(overrides: Partial<GatewayDependencies> = {}) {
  const deps = { ...dependencies, ...overrides };
  const breaker = new CircuitBreaker(deps.now);
  const dailyExhaustion = new Map<AiProvider, number>();

  async function* route<T, Content extends AiContent>(
    options: GatewayRequest<T, Content>, operation: Operation<T, Content>,
  ): AsyncGenerator<StreamUpdate, AiResult<T>> {
    const { signal, estimatedTokens, input, feature, validate } = options;
    const requestSignal = signal ?? new AbortController().signal;
    throwIfAborted(requestSignal);
    const imageCount = imageParts(input.messages).length;
    const reservedTokens = estimatedTokens + imageCount * tokensPerImage;
    if (!Number.isSafeInteger(estimatedTokens) || estimatedTokens < 0 || reservedTokens > 2_000_000
      || (imageCount > 0 && (feature !== "moderate" || "text" in operation))) {
      throw new AiError("config");
    }

    const mock = getMockMode();
    let config: AiConfig;
    try {
      config = mock ? defaultAiConfig : await abortable(deps.config(), requestSignal);
    } catch {
      throwIfAborted(requestSignal);
      console.warn({ status: "error", code: "AI_CONFIG_READ_FAILED" });
      throw new AiError("unavailable");
    }
    const configuredCandidates = mock ? [createMockCandidate(mock)]
      : imageCount > 0 ? deps.candidates(feature, config, true) : deps.candidates(feature, config);
    const candidates = imageCount > 0 ? configuredCandidates.filter(({ vision }) => vision) : configuredCandidates;
    if (imageCount > 0 && !candidates.length) throw new AiError("config");
    const chunkMs = Math.min(input.timeoutMs ?? config.timeouts.chunkMs, config.timeouts.chunkMs);
    const outputCap = Math.max(1, 2 * reservedTokens);
    const maxOutputTokens = Math.min(input.maxOutputTokens ?? outputCap, outputCap);
    if (!Number.isSafeInteger(chunkMs) || chunkMs < 1 || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) {
      throw new AiError("config");
    }

    const skippedProviders = new Set<AiProvider>();
    let invalidModerationOutput: AiError | undefined;
    for (const { adapter, model } of candidates) {
      const provider = adapter.id;
      const breakerKey = `${provider}:${model}` as const;
      if (skippedProviders.has(provider) || (dailyExhaustion.get(provider) ?? -Infinity) > deps.now()) continue;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        throwIfAborted(requestSignal, provider);
        const settle = breaker.acquire(breakerKey, config.breakerFailures);
        if (!settle) break;
        try {
          const reservationStarted = deps.now();
          const reservation = provider === "mock" ? { ok: true as const, minuteRemaining: 1 }
            : await abortable(deps.reserve(provider, reservedTokens, requestSignal), requestSignal);
          if (!reservation.ok) {
            settle("neutral");
            if (reservation.reason === "rpd") dailyExhaustion.set(provider, nextPacificMidnight(reservationStarted));
            skippedProviders.add(provider);
            break;
          }
          throwIfAborted(requestSignal, provider);
          options.onReservation?.(provider, reservation.minuteRemaining ?? 0);
        } catch {
          settle("neutral");
          throwIfAborted(requestSignal, provider);
          console.warn({ provider, model, status: "skipped", code: "AI_CAPACITY_RESERVE_FAILED" });
          skippedProviders.add(provider);
          break;
        }

        const started = deps.now();
        const controller = new AbortController();
        const attemptSignal = AbortSignal.any([requestSignal, controller.signal]);
        const timeout = () => controller.abort(new AiError("timeout", provider));
        const chunkTimer = setTimeout(timeout, chunkMs);
        const firstTokenTimer = "text" in operation ? setTimeout(timeout, config.timeouts.firstTokenMs) : undefined;
        const request: AiRequest<Content> = { ...input, model, maxOutputTokens, timeoutMs: chunkMs };
        let ttftMs: number | null = null;
        let completion: AiCompletion | undefined;
        let status: UsageEntry["status"] = "error";
        let failure: AiError | undefined;
        let iterator: AsyncIterator<string, AiCompletion, void> | undefined;
        try {
          let output: T;
          if ("text" in operation) {
            iterator = operation.stream(adapter, request, attemptSignal);
            let text = "";
            for (;;) {
              throwIfAborted(attemptSignal, provider);
              const part = await abortable(iterator.next(), attemptSignal);
              if (part.done) {
                completion = part.value;
                iterator = undefined;
                break;
              }
              if (!part.value) continue;
              ttftMs ??= deps.now() - started;
              clearTimeout(firstTokenTimer);
              text += part.value;
              yield { type: "delta", delta: part.value };
            }
            output = operation.text(text);
          } else {
            const result = await abortable(operation.object(adapter, request, attemptSignal), attemptSignal);
            const { output: object, ...metrics } = result;
            completion = metrics;
            output = object;
          }

          throwIfAborted(attemptSignal, provider);
          if (completion.finishReason === "content-filter") status = "blocked";
          const usable = completion.finishReason === "stop" && ("object" in operation || ttftMs !== null);
          if (!usable || (validate && !await abortable(Promise.resolve().then(() => validate(output)), attemptSignal))) {
            throw new AiError("invalid_output", provider);
          }
          throwIfAborted(attemptSignal, provider);
          status = "ok";
          settle("success");
          return { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens,
            cachedTokens: completion.cachedTokens, finishReason: completion.finishReason, model, output };
        } catch (error) {
          failure = requestSignal.aborted ? new AiError("aborted", provider)
            : error instanceof AiError ? error : new AiError("unavailable", provider);
          completion ??= failure.usage;
          if (completion?.finishReason === "content-filter") status = "blocked";
          settle(failure.kind === "aborted" || failure.kind === "config" ? "neutral" : "failure");
        } finally {
          clearTimeout(firstTokenTimer);
          clearTimeout(chunkTimer);
          controller.abort();
          if (iterator) void iterator.return?.().catch(() => {});
          if (status !== "ok" && !failure) settle("neutral");
          deps.record({ actor: options.actor?.userId ?? null, feature, provider, model, usage: completion,
            latencyMs: deps.now() - started, ttftMs, status });
        }

        if (failure.kind === "aborted") throw failure;
        if ((imageCount > 0 || feature === "moderate") && failure.kind === "invalid_output") {
          invalidModerationOutput = failure;
        }
        throwIfAborted(requestSignal, provider);
        if (ttftMs !== null) yield { type: "reset" };

        // Restart streamed or invalid output with the next provider.
        if (ttftMs !== null || failure.kind === "invalid_output") {
          skippedProviders.add(provider);
          break;
        }
        if (attempt + 1 === maxAttempts || breaker.isCoolingDown(breakerKey) ||
          (failure.kind !== "rate_limited" && failure.kind !== "unavailable")) break;
        const wait = retryDelay(attempt, deps.random, failure.retryAfterMs);
        if (wait >= chunkMs) break;
        await deps.sleep(wait, requestSignal);
      }
    }
    throwIfAborted(requestSignal);
    throw invalidModerationOutput ?? new AiError("unavailable");
  }

  return {
    async *stream(options: GatewayRequest<string, string>): AsyncGenerator<AiStreamEvent> {
      const result = yield* route(options, {
        text: (text) => text,
        stream: (adapter, request, signal) => adapter.streamText(request, signal),
      });
      yield { type: "finish", result };
    },
    async object<T>(options: GatewayRequest<T> & { mockOutput?: unknown }, schema: z.ZodType<T>) {
      const result = await route(options, {
        object: (adapter, request, signal) => adapter.generateObject({ ...request, mockOutput: options.mockOutput }, schema, signal),
      }).next();
      if (!result.done) throw new AiError("config");
      return result.value;
    },
  };
}

export const aiGateway = createAiGateway();
