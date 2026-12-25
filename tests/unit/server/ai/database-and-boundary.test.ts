import { dirname, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";
import { reserveCapacity } from "@/server/ai/capacity";
import { getAiConfig } from "@/server/ai/config";
import { recordAiUsage } from "@/server/ai/usage";

const { rpc, configQuery, after } = vi.hoisted(() => ({ rpc: vi.fn(), configQuery: vi.fn(), after: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({
  getServiceClient: () => ({
    rpc,
    schema: (schema: string) => ({
      from: (table: string) => ({ select: (columns: string) => ({
        in: (column: string, keys: string[]) => configQuery(schema, table, columns, column, keys),
      }) }),
    }),
  }),
}));
vi.mock("next/server", () => ({ after }));

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.clearAllMocks(); });

it("coalesces concurrent config reads and refreshes after one minute", async () => {
  vi.useFakeTimers();
  configQuery.mockResolvedValue({ data: [{ key: "ai.timeouts", value: { firstTokenMs: 10, chunkMs: 25 } }] });
  const results = await Promise.all([getAiConfig(), getAiConfig()]);
  expect(results[0]).toBe(results[1]);
  expect(results[0].timeouts).toEqual({ firstTokenMs: 10, chunkMs: 25 });
  expect(configQuery).toHaveBeenCalledExactlyOnceWith("public", "app_config", "key,value", "key", expect.arrayContaining(["ai.limits.gemini"]));
  vi.setSystemTime(Date.now() + 59_999);
  expect(await getAiConfig()).toBe(results[0]);
  vi.setSystemTime(Date.now() + 1);
  expect(await getAiConfig()).not.toBe(results[0]);
  expect(configQuery).toHaveBeenCalledTimes(2);
});

it("uses the shared service RPC to reserve capacity and propagates the cancellation signal", async () => {
  const signal = new AbortController().signal;
  const abortSignal = vi.fn().mockResolvedValue({ data: { ok: false, reason: "rpd", retryAfter: 500 } });
  rpc.mockReturnValue({ abortSignal });
  await expect(reserveCapacity("gemini", 120, signal)).resolves.toEqual({ ok: false, reason: "rpd" });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("ai_reserve_capacity", { p_provider: "gemini", p_tokens: 120 });
  expect(abortSignal).toHaveBeenCalledExactlyOnceWith(signal);
});

it("schedules record_ai_usage with metadata only and maps the feature to its database enum", async () => {
  rpc.mockResolvedValue({ error: null });
  recordAiUsage({
    actor: "00000000-0000-4000-8000-000000000000", feature: "extract", provider: "gemini", model: "gemini-test",
    usage: { inputTokens: 12, outputTokens: 6, cachedTokens: 3 }, latencyMs: 25, ttftMs: 10, status: "ok",
  });
  expect(rpc).not.toHaveBeenCalled();
  const [[persist]] = after.mock.calls;
  await persist();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("record_ai_usage", {
    p_actor: "00000000-0000-4000-8000-000000000000", p_feature: "glossary_extract", p_provider: "gemini",
    p_model: "gemini-test", p_input: 12, p_output: 6, p_cached: 3, p_latency_ms: 25, p_ttft_ms: 10, p_status: "ok",
  });
});

it("keeps mock usage off nonlocal databases", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
  recordAiUsage({ actor: null, feature: "translate", provider: "mock", model: "mock", latencyMs: 25, ttftMs: null, status: "error" });
  expect(after).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("has no Client Component importing the server AI gateway", () => {
  const src = resolve("src");
  const ai = resolve(src, "server/ai");
  const matches: string[] = [];
  for (const file of ts.sys.readDirectory(src, [".ts", ".tsx", ".js", ".jsx"], undefined, ["**/*"])) {
    const source = ts.createSourceFile(file, ts.sys.readFile(file) ?? "", ts.ScriptTarget.Latest, true);
    const client = source.statements.some((node) => ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)
      && node.expression.text === "use client");
    if (!client) continue;
    function visit(node: ts.Node) {
      const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
          || (ts.isIdentifier(node.expression) && node.expression.text === "require")) ? node.arguments[0] : undefined;
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const target = specifier.text.startsWith("@/") ? resolve(src, specifier.text.slice(2)) : resolve(dirname(file), specifier.text);
        if (target === ai || target.startsWith(`${ai}${sep}`)) {
          matches.push(`${relative(src, file)}: ${specifier.text}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect(matches).toEqual([]);
}, 30_000); // phân tích cú pháp toàn bộ src: vượt 5 s khi chạy cùng lint/build
