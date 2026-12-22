import "server-only";

import { APICallError, generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output, streamText, zodSchema,
  type LanguageModel, type LanguageModelUsage, type ModelMessage } from "ai";
import type { z } from "zod";
import { writeServerLog } from "@/server/log/logger";
import { readRetryAfter, throwIfAborted } from "../retry";
import { AiError, imageParts, type AiCompletion, type AiContent, type AiMessage, type AiProvider, type AiProviderAdapter, type AiRequest } from "../types";

type Settings = Pick<Parameters<typeof generateText>[0], "providerOptions" | "reasoning"> & {
  model: LanguageModel;
  textOnly?: boolean;
};

function sdkMessage({ role, content }: AiMessage, provider: AiProvider): ModelMessage {
  if (typeof content === "string") return { role, content };
  if (role === "assistant") {
    return { role, content: content.map((part) => {
      if (part.type !== "text") throw new AiError("config", provider);
      return part;
    }) };
  }
  return { role, content: content.map((part) => part.type === "text" ? part
    : { type: "image", image: part.data, mediaType: part.mediaType }) };
}

function completion(model: string, finishReason: string, usage?: LanguageModelUsage): AiCompletion {
  return {
    model, finishReason,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    cachedTokens: usage?.inputTokenDetails.cacheReadTokens ?? 0,
  };
}

function classifyError(error: unknown, id: AiProvider, model: string): AiError {
  if (error instanceof AiError) return error;
  if (APICallError.isInstance(error)) {
    const { statusCode } = error;
    const retryAfter = readRetryAfter(error.responseHeaders);
    if (statusCode === 429) return new AiError("rate_limited", id, retryAfter);
    if (statusCode === 408) return new AiError("timeout", id);
    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) return new AiError("config", id);
    return new AiError("unavailable", id, retryAfter);
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    return new AiError("invalid_output", id, undefined, completion(model, error.finishReason ?? "error", error.usage));
  }
  if (NoOutputGeneratedError.isInstance(error)) return new AiError("invalid_output", id);
  if (error instanceof DOMException && error.name === "TimeoutError") return new AiError("timeout", id);
  if (error instanceof DOMException && error.name === "AbortError") return new AiError("aborted", id);
  return new AiError("unavailable", id);
}

function normalizeError(error: unknown, provider: AiProvider, signal: AbortSignal, model: string): AiError {
  if (signal.aborted) {
    error = signal.reason instanceof AiError && signal.reason.kind === "timeout"
      ? signal.reason : new AiError("aborted", provider);
  }
  const failure = classifyError(error, provider, model);
  if (failure.kind !== "aborted") {
    const statusCode = APICallError.isInstance(error) ? error.statusCode ?? null : null;
    writeServerLog({
      level: "warn", event: "ai_provider_error", code: "AI_PROVIDER_ERROR",
      route: null, status: null, requestId: null, userId: null,
      diagnostics: { provider, model, statusCode, kind: failure.kind },
    });
  }
  return failure;
}

export function createSdkAdapter(
  id: AiProvider,
  select: (model: string) => Settings,
): AiProviderAdapter {
  function options(request: AiRequest<AiContent>, signal: AbortSignal, objectOutput = false) {
    throwIfAborted(signal, id);
    const { textOnly, ...settings } = select(request.model);
    if (textOnly && (objectOutput || imageParts(request.messages).length)) throw new AiError("config", id);
    return {
      ...settings,
      system: request.system,
      messages: request.messages.map((message) => sdkMessage(message, id)),
      maxOutputTokens: request.maxOutputTokens,
      temperature: request.temperature,
      abortSignal: signal,
      timeout: request.timeoutMs,
      maxRetries: 0,
      onWarning: () => {},
      telemetry: { isEnabled: false, recordInputs: false, recordOutputs: false },
    };
  }

  return {
    id,
    async *streamText(request, signal) {
      try {
        const result = streamText({ ...options(request, signal), onError: () => {} });
        for await (const part of result.stream) {
          if (part.type === "text-delta" && part.text) yield part.text;
          if (part.type === "finish") return completion(request.model, part.finishReason, part.totalUsage);
          if (part.type === "error") throw part.error;
          if (part.type === "abort") throw new AiError("aborted", id);
        }
        throw new AiError("unavailable", id);
      } catch (error) {
        throw normalizeError(error, id, signal, request.model);
      }
    },
    async generateObject<T>(request: AiRequest<AiContent>, schema: z.ZodType<T>, signal: AbortSignal) {
      try {
        const result = await generateText({ ...options(request, signal, true), output: Output.object({ schema: zodSchema(schema) }) });
        const usage = completion(request.model, result.finishReason, result.totalUsage);
        if (result.output === undefined) throw new AiError("invalid_output", id, undefined, usage);
        return { ...usage, output: result.output };
      } catch (error) {
        throw normalizeError(error, id, signal, request.model);
      }
    },
  };
}
