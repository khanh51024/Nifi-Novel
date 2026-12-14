import "server-only";

import type { z } from "zod";
import { sleep, throwIfAborted } from "../retry";
import { AiError, type AiCompletion, type AiObjectRequest, type AiProviderAdapter, type AiRequest } from "../types";

export const mockModes = ["1", "slow", "fail-first", "rate-limit"] as const;
export type MockMode = (typeof mockModes)[number];

function completion(request: AiRequest, output: string): AiCompletion {
  const inputChars = request.system.length + request.messages.reduce((sum, message) => sum + message.content.length, 0);
  return {
    model: request.model, finishReason: "stop", cachedTokens: 0,
    inputTokens: Math.ceil(inputChars / 4), outputTokens: Math.ceil(output.length / 4),
  };
}

export function createMockAdapter(mode: MockMode): AiProviderAdapter {
  // The gateway reuses the request's message array on retry. No content needs to be stored as a key.
  const failedBlocks = new WeakSet<AiRequest["messages"]>();
  function intercept(request: AiRequest, signal: AbortSignal) {
    throwIfAborted(signal, "mock");
    if (mode === "rate-limit") throw new AiError("rate_limited", "mock", 1_000);
    if (mode === "fail-first" && !failedBlocks.has(request.messages)) {
      failedBlocks.add(request.messages);
      throw new AiError("unavailable", "mock");
    }
  }

  return {
    id: "mock",
    async *streamText(request, signal) {
      intercept(request, signal);
      const source = request.messages.filter(({ role }) => role === "user").map(({ content }) => content).join("\n\n");
      const paragraphs = source.split(/(?=\[\[\d+\]\])|\r?\n[\t ]*\r?\n/).filter((part) => part.trim());
      let output = "";
      for (const paragraph of paragraphs) {
        if (mode === "slow") await sleep(250, signal);
        throwIfAborted(signal, "mock");
        const translated = paragraph.trim().replace(/^(\[\[\d+\]\]\s*)?/, "$1[VI] ");
        const delta = output ? `\n\n${translated}` : translated;
        output += delta;
        yield delta;
      }
      return completion(request, output);
    },
    async generateObject<T>(request: AiObjectRequest, schema: z.ZodType<T>, signal: AbortSignal) {
      intercept(request, signal);
      if (mode === "slow") await sleep(250, signal);
      const parsed = await schema.safeParseAsync(request.mockOutput ?? {});
      if (!parsed.success) throw new AiError("invalid_output", "mock");
      return { ...completion(request, JSON.stringify(parsed.data) ?? ""), output: parsed.data };
    },
  };
}
