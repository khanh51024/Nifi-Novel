import "server-only";

import type { z } from "zod";

export type AiFeature = "translate" | "moderate" | "extract";
export type AiProvider = "gemini" | "openrouter" | "grok" | "mock";
export type AiLanguage = "en" | "zh" | "vi";
export type AiErrorKind = "rate_limited" | "unavailable" | "timeout" | "invalid_output" | "aborted" | "config";

export type AiUsage = { inputTokens: number; outputTokens: number; cachedTokens: number };
export type AiCompletion = AiUsage & { model: string; finishReason: string };
export type AiResult<T> = AiCompletion & { output: T };

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    readonly provider?: AiProvider,
    readonly retryAfterMs?: number,
    readonly usage?: AiCompletion,
  ) {
    super(kind);
    this.name = "AiError";
  }
}

export type AiMessage = { role: "user" | "assistant"; content: string };

export type AiInput = {
  system: string;
  messages: readonly AiMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
};

export type AiRequest = AiInput & { model: string; maxOutputTokens: number; timeoutMs: number };
export type AiObjectRequest = AiRequest & { mockOutput?: unknown };

export interface AiProviderAdapter {
  readonly id: AiProvider;
  streamText(request: AiRequest, signal: AbortSignal): AsyncGenerator<string, AiCompletion, void>;
  generateObject<T>(request: AiObjectRequest, schema: z.ZodType<T>, signal: AbortSignal): Promise<AiResult<T>>;
}
