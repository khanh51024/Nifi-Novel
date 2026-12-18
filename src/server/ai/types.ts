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

export type AiImagePart = { type: "image"; data: Uint8Array; mediaType: string };
export type AiMessagePart = { type: "text"; text: string } | AiImagePart;
export type AiContent = string | readonly AiMessagePart[];
export type AiMessage<Content extends AiContent = AiContent> = { role: "user" | "assistant"; content: Content };

export type AiInput<Content extends AiContent = AiContent> = {
  system: string;
  messages: readonly AiMessage<Content>[];
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
};

export type AiRequest<Content extends AiContent = string> = AiInput<Content> & {
  model: string; maxOutputTokens: number; timeoutMs: number;
};
export type AiObjectRequest = AiRequest<AiContent> & { mockOutput?: unknown };

export const tokensPerImage = 1_024;

export function imageParts(messages: readonly AiMessage[]): AiImagePart[] {
  return messages.flatMap(({ content }) => typeof content === "string"
    ? [] : content.filter((part) => part.type === "image"));
}

export interface AiProviderAdapter {
  readonly id: AiProvider;
  streamText(request: AiRequest, signal: AbortSignal): AsyncGenerator<string, AiCompletion, void>;
  generateObject<T>(request: AiObjectRequest, schema: z.ZodType<T>, signal: AbortSignal): Promise<AiResult<T>>;
}
