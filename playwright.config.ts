import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Bản build + 4 trình duyệt: giới hạn worker để Firefox không crash renderer vì thiếu bộ nhớ.
  workers: process.env.E2E_PROD ? 3 : undefined,
  reporter: process.env.CI ? "github" : "line",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    serviceWorkers: "block",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Firefox (Playwright) thỉnh thoảng crash renderer khi axe quét trang ("Page crashed"), không do ứng dụng:
    // cho chạy lại 1 lần, báo cáo vẫn ghi "flaky".
    { name: "firefox", retries: 1, use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // E2E_PROD=1: chạy trên bản build (ổn định, không biên dịch nguội như dev server).
    command: process.env.E2E_PROD ? `pnpm build && pnpm exec next start -p ${PORT}` : "pnpm dev",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: process.env.E2E_PROD ? 300_000 : 120_000,
    // Dịch AI trong E2E luôn dùng mock adapter (chỉ có hiệu lực khi APP_ORIGIN là localhost) — không gọi nhà cung cấp thật.
    // GIPHY luôn được stub bằng page.route trong E2E; khóa giả chỉ để bản build bật tab GIF (không gọi mạng thật).
    // APP_ORIGIN được ghim theo cổng E2E: bản build bắt buộc có nó (kiểm tra Origin, cookie không Secure trên http)
    // và E2E không được phụ thuộc .env.local của máy.
    env: {
      AI_MOCK: process.env.AI_MOCK ?? "1",
      NEXT_PUBLIC_GIPHY_KEY: "e2e-dummy-giphy-key",
      APP_ORIGIN: `http://localhost:${PORT}`,
      NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
      // Turnstile chỉ chặn ở client; E2E không gọi Cloudflare.
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
    },
  },
});
