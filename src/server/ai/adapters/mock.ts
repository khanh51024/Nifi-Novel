import "server-only";

import sharp from "sharp";
import type { z } from "zod";
import { COVER_MAX_PIXELS } from "@/lib/contracts/studio";
import { contentEnd, contentStart, glossaryPrefix } from "../pipeline/prompt";
import { sleep, throwIfAborted } from "../retry";
import { AiError, imageParts, tokensPerImage, type AiCompletion, type AiContent, type AiImagePart,
  type AiObjectRequest, type AiProviderAdapter, type AiRequest } from "../types";

export const mockModes = ["1", "slow", "fail-first", "rate-limit"] as const;
export type MockMode = (typeof mockModes)[number];

function messageText(content: AiContent): string {
  return typeof content === "string" ? content : content.flatMap((part) => part.type === "text" ? [part.text] : []).join("");
}

function completion(request: AiRequest<AiContent>, output: string): AiCompletion {
  const inputChars = request.system.length + request.messages.reduce((sum, message) => sum + messageText(message.content).length, 0);
  return {
    model: request.model, finishReason: "stop", cachedTokens: 0,
    inputTokens: Math.ceil(inputChars / 4) + imageParts(request.messages).length * tokensPerImage,
    outputTokens: Math.ceil(output.length / 4),
  };
}

async function isRedImage({ data }: AiImagePart) {
  const [red, green, blue] = await sharp(data, { limitInputPixels: COVER_MAX_PIXELS })
    .flatten({ background: "#fff" }).resize(1, 1, { fit: "fill" }).toColourspace("srgb").raw().toBuffer();
  return red > 200 && green < 60 && blue < 60;
}

function translateChapter(source: string): string[] | undefined {
  const start = source.indexOf(`\n${contentStart}`);
  if (start < 0) return;
  const openingEnd = source.indexOf(">\n", start);
  if (openingEnd < 0) return;
  const tagId = source.slice(start + contentStart.length + 1, openingEnd);
  const closing = `\n${contentEnd}${tagId}>`;
  if (!source.endsWith(closing)) return;
  const glossaryLine = source.slice(0, start).split("\n").find((line) => line.startsWith(glossaryPrefix));
  const terms: { source: string; target: string }[] = JSON.parse(glossaryLine?.slice(glossaryPrefix.length) ?? "[]");
  const content = source.slice(openingEnd + 2, -closing.length);
  return content.split("\n").map((line) => {
    const entry = /^(\[\[(?:\d+|title)\]\]) (.+)$/.exec(line);
    if (!entry) throw new AiError("invalid_output", "mock");
    const text: string = JSON.parse(entry[2]);
    const targets = terms.filter((term) => text.toLowerCase().includes(term.source.toLowerCase())).map((term) => term.target);
    const sample = "Đây là phần văn bản tiếng Việt dùng để kiểm thử.";
    const count = Math.max(1, Math.ceil(text.length * 0.3 / sample.length));
    return `${entry[1]} ${Array<string>(count).fill(sample).concat(targets).join(" ")}`;
  });
}

export function createMockAdapter(mode: MockMode): AiProviderAdapter {
  // The gateway reuses the request's message array on retry. No content needs to be stored as a key.
  const failedBlocks = new WeakSet<AiRequest<AiContent>["messages"]>();
  function intercept(request: AiRequest<AiContent>, signal: AbortSignal) {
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
      const paragraphs = translateChapter(source) ?? source.split(/(?=\[\[\d+\]\])|\r?\n[\t ]*\r?\n/)
        .filter((part) => part.trim()).map((part) => part.trim().replace(/^(\[\[\d+\]\]\s*)?/, "$1[VI] "));
      let output = "";
      for (const translated of paragraphs) {
        if (mode === "slow") await sleep(250, signal);
        throwIfAborted(signal, "mock");
        const delta = output ? `\n\n${translated}` : translated;
        output += delta;
        yield delta;
      }
      return completion(request, output);
    },
    async generateObject<T>(request: AiObjectRequest, schema: z.ZodType<T>, signal: AbortSignal) {
      intercept(request, signal);
      if (mode === "slow") await sleep(250, signal);
      let output = request.mockOutput;
      const moderation = request.messages.filter(({ role }) => role === "user")
        .map(({ content }) => messageText(content)).find((text) => text.startsWith("<moderation-data-"));
      if (output === undefined && moderation) {
        const images = imageParts(request.messages);
        let red = false;
        for (const image of images) {
          red = await isRedImage(image);
          if (red) break;
        }
        const decision = red || moderation.includes("[[mock-reject]]") ? "reject"
          : moderation.includes("[[mock-review]]") ? "review" : "approve";
        output = {
          decision, category: decision === "approve" ? "none" : "spam",
          severity: { approve: 0, review: 0.5, reject: 1 }[decision], reason: "Kết quả kiểm duyệt kiểm thử",
          ...(images.length > 0 && { aiGenerated: null, offTopic: null, visibleText: null }),
        };
      }
      const parsed = await schema.safeParseAsync(output ?? {});
      if (!parsed.success) throw new AiError("invalid_output", "mock");
      return { ...completion(request, JSON.stringify(parsed.data) ?? ""), output: parsed.data };
    },
  };
}
