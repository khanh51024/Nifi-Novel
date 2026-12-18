import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defaultAiConfig } from "@/server/ai/config";
import { createAiGateway } from "@/server/ai/gateway";
import { selectCandidates } from "@/server/ai/registry";
import type { AiInput } from "@/server/ai/types";

const schema = z.strictObject({ decision: z.literal("approve") });
const bytes = new Uint8Array([137, 80, 78, 71]);
const input: AiInput = {
  system: "Classify the input",
  messages: [{ role: "user", content: [
    { type: "text", text: "Intro" },
    { type: "image", data: bytes, mediaType: "image/png" },
    { type: "text", text: "End" },
  ] }],
};
const request = { feature: "moderate" as const, input, estimatedTokens: 200 };

function setup({ vision = true } = {}) {
  const config = {
    ...defaultAiConfig,
    providers: { ...defaultAiConfig.providers, moderate: ["openrouter", "gemini"] as const },
    models: { ...defaultAiConfig.models, gemini: {
      ...defaultAiConfig.models.gemini,
      moderate: vision
        ? ["gemma-4-31b-it", "gemma-4-12b-it", "gemma-4-4b-it", "gemini-3.1-flash-lite"]
        : ["gemma-4-31b-it"],
    } },
  };
  const reserve = vi.fn(async () => ({ ok: true as const }));
  const readConfig = vi.fn(async () => config);
  const gateway = createAiGateway({
    config: readConfig, reserve, record: vi.fn(),
    candidates: (feature, config, requireVision) => selectCandidates(feature, config, {
      GOOGLE_GENERATIVE_AI_API_KEY: "fixture", OPENROUTER_API_KEY: "fixture",
    }, requireVision),
  });
  const fetch = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", fetch);
  return { gateway, fetch, reserve, readConfig };
}

function geminiResponse(text: string) {
  return Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] });
}

beforeEach(() => vi.stubEnv("AI_MOCK", ""));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("AI vision routing", () => {
  it("reserves image capacity and delivers typed image bytes only to a vision candidate", async () => {
    const { gateway, fetch, reserve } = setup();
    fetch.mockResolvedValueOnce(geminiResponse('{"decision":"approve"}'));
    expect(await gateway.object(request, schema)).toMatchObject({ model: "gemini-3.1-flash-lite", output: { decision: "approve" } });
    expect(reserve).toHaveBeenCalledExactlyOnceWith("gemini", 1_224, expect.any(AbortSignal));
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toContain("models/gemini-3.1-flash-lite:");
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts).toEqual([
      { text: "Intro" },
      { inlineData: { mimeType: "image/png", data: Buffer.from(bytes).toString("base64") } },
      { text: "End" },
    ]);
  });

  it("keeps legacy text requests on the configured fallback order", async () => {
    const { gateway, fetch, reserve } = setup({ vision: false });
    fetch.mockResolvedValueOnce(Response.json({
      id: "fixture", model: defaultAiConfig.models.openrouter.moderate[0],
      choices: [{ index: 0, message: { role: "assistant", content: '{"decision":"approve"}' }, finish_reason: "stop" }],
    }));
    const text = { ...request, input: { ...input, messages: [{ role: "user" as const, content: "Văn bản mẫu" }] } };
    expect(await gateway.object(text, schema)).toMatchObject({ output: { decision: "approve" } });
    expect(reserve).toHaveBeenCalledExactlyOnceWith("openrouter", 200, expect.any(AbortSignal));
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).messages).toContainEqual({ role: "user", content: "Văn bản mẫu" });
  });

  it("fails configuration without reserving capacity when all candidates lack vision", async () => {
    const { gateway, fetch, reserve } = setup({ vision: false });
    await expect(gateway.object(request, schema)).rejects.toMatchObject({ kind: "config" });
    expect(reserve).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["translate", "extract"] as const)("rejects image input for %s before consulting configuration", async (feature) => {
    const { gateway, readConfig, fetch } = setup();
    await expect(gateway.object({ ...request, feature }, schema)).rejects.toMatchObject({ kind: "config" });
    expect(readConfig).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports invalid output when the vision response fails schema validation", async () => {
    const { gateway, fetch } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetch.mockResolvedValueOnce(geminiResponse('{"decision":false}'));
    await expect(gateway.object(request, schema)).rejects.toMatchObject({ kind: "invalid_output" });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
