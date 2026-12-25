import { createHash } from "node:crypto";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../../next.config";
import { READER_INIT_SCRIPT, THEME_INIT_SCRIPT } from "@/lib/security/inline-scripts";
import { config, proxy } from "@/proxy";
import { contentSecurityPolicy } from "@/server/security/csp";
import { cspHeader, cspReportOnlyHeader } from "@/server/security/headers";

afterEach(() => vi.unstubAllEnvs());

describe("Content Security Policy", () => {
  it("uses SRI for bundles and hashes the exact application script text", () => {
    vi.stubEnv("NODE_ENV", "production");
    const expectedHashes = [THEME_INIT_SCRIPT, READER_INIT_SCRIPT].map(
      (script) => `'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`,
    );
    const scriptDirective = `script-src 'self' ${expectedHashes.join(" ")} https://challenges.cloudflare.com`;

    expect(nextConfig.experimental?.sri).toEqual({ algorithm: "sha256" });
    expect(contentSecurityPolicy().split("; ")).toContain(scriptDirective);
    expect(contentSecurityPolicy("test-nonce").split("; ")).toEqual(expect.arrayContaining([
      scriptDirective.replace("'self'", "'self' 'nonce-test-nonce' 'strict-dynamic'"),
      expect.stringMatching(/^style-src 'self' 'nonce-test-nonce'.*'sha256-47DEQpj8HBSa\+\/TImW\+5JCeuQeRkm5NMpJWZG3hSuFU='$/),
      "style-src-attr 'unsafe-inline'",
      "worker-src 'self'",
      expect.stringMatching(/^connect-src .*https:\/\/cdn\.jsdelivr\.net$/),
    ]));
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("omits insecure request upgrading for HTTP loopback origin %s", (origin) => {
    vi.stubEnv("APP_ORIGIN", origin);
    expect(contentSecurityPolicy().split("; ")).not.toContain("upgrade-insecure-requests");
  });

  it.each([
    "https://localhost:3000",
    "http://localhost.example",
    "http://192.168.1.10:3000",
    "https://nifi.example",
    "http://localhost:3000/path",
    "http://user@localhost:3000",
    "http://localhost:65536",
    "http:localhost",
    "invalid-origin",
    undefined,
  ])("keeps insecure request upgrading for APP_ORIGIN=%j", (origin) => {
    vi.stubEnv("APP_ORIGIN", origin);
    expect(contentSecurityPolicy().split("; ")).toContain("upgrade-insecure-requests");
  });

  it.each([
    ["", cspHeader, cspReportOnlyHeader],
    ["1", cspReportOnlyHeader, cspHeader],
  ])("uses the selected response header with CSP_REPORT_ONLY=%j", async (value, active, inactive) => {
    vi.stubEnv("CSP_REPORT_ONLY", value);
    const clientNonce = "client-supplied-nonce";
    const request = new NextRequest("https://nifi.example/dieu-khoan", {
      headers: { [cspHeader]: `script-src 'nonce-${clientNonce}'`, "x-nonce": clientNonce },
    });
    const first = await proxy(request);
    const second = await proxy(request);
    const forwardedNonce = first.headers.get("x-middleware-request-x-nonce");
    const policy = first.headers.get(active);

    expect(forwardedNonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(forwardedNonce).not.toBe(second.headers.get("x-middleware-request-x-nonce"));
    expect(policy).toContain(`'nonce-${forwardedNonce}' 'strict-dynamic'`);
    expect(policy).not.toContain(clientNonce);
    expect(first.headers.has(inactive)).toBe(false);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    ["/", true],
    ["/truyen/mau/chuong-1", true],
    ["/dieu-khoan", true],
    ["/admin/nguoi-dung", true],
    ["/dang-nhap", true],
    ["/khong-ton-tai.html", true],
    ["/api/v1/health", false],
    ["/auth/callback", false],
    ["/_next/static/app.js", false],
    ["/favicon.ico", false],
    ["/sw.js", false],
  ])("matches %s only when it can render an App Router document", (path, matches) => {
    const url = "https://nifi.example" + path;
    expect(unstable_doesMiddlewareMatch({ config, nextConfig, url })).toBe(matches);
  });
});
