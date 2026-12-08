import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": r("./src"),
      // `server-only` ném lỗi ngoài môi trường react-server; trong unit test dùng bản rỗng của chính gói đó.
      "server-only": r("./node_modules/server-only/empty.js"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "src/**/*.test.ts"],
    passWithNoTests: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      include: ["src/server/**", "src/lib/**"],
      thresholds: { "src/server/**": { lines: 80 } },
    },
  },
});
