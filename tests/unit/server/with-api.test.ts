import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { GET } from "@/app/api/v1/health/route";
import { withApi } from "@/server/http/with-api";

const { getPublicFeatureFlags } = vi.hoisted(() => ({ getPublicFeatureFlags: vi.fn() }));
vi.mock("@/server/services/feature-flags", () => ({ getPublicFeatureFlags }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));

const url = "https://nifi.example/api/v1/health";

beforeEach(() => {
  getPublicFeatureFlags.mockReset().mockResolvedValue({ maintenance: false, giphy: true });
});
afterEach(() => vi.unstubAllEnvs());

describe("withApi", () => {
  it("returns health without making an auth request and generates per-request IDs", async () => {
    const request = new NextRequest(url);
    const first = await GET(request, {});
    const second = await GET(request, {});
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true });
    expect(first.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.headers.get("x-request-id")).not.toBe(second.headers.get("x-request-id"));
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("accepts a trusted Origin for %s", async (method) => {
    vi.stubEnv("APP_ORIGIN", "https://nifi.example/");
    const handler = vi.fn(() => Response.json({ ok: true }));
    const request = new NextRequest("https://internal.example/api/v1/test", {
      method, headers: { origin: "https://nifi.example" },
    });
    const response = await withApi(handler)(request, {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(handler).toHaveBeenCalledOnce();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("returns RFC 9457 during maintenance for %s", async (method) => {
    vi.stubEnv("APP_ORIGIN", "https://nifi.example");
    getPublicFeatureFlags.mockResolvedValue({ maintenance: true, giphy: true });
    const handler = vi.fn();
    const request = new NextRequest("https://nifi.example/api/v1/admin-extra", {
      method, headers: { origin: "https://nifi.example" },
    });
    const response = await withApi(handler)(request, {});
    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ type: "/errors/maintenance", code: "MAINTENANCE", status: 503 });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    ["PUT", "/api/v1/admin/config"], ["POST", "/api/v1/auth/mfa/verify"], ["GET", "/api/v1/comments"],
  ])("allows %s %s during maintenance", async (method, path) => {
    vi.stubEnv("APP_ORIGIN", "https://nifi.example");
    getPublicFeatureFlags.mockResolvedValue({ maintenance: true, giphy: true });
    const request = new NextRequest(`https://nifi.example${path}`, {
      method, headers: { origin: "https://nifi.example" },
    });
    const response = await withApi(() => Response.json({ ok: true }))(request, {});
    expect(response.status).toBe(200);
    expect(getPublicFeatureFlags).not.toHaveBeenCalled();
  });

  it.each([null, "null", "https://other.example", "https://nifi.example:444", "http://nifi.example"])(
    "rejects the untrusted Origin %s before calling the handler", async (origin) => {
      vi.stubEnv("APP_ORIGIN", "https://nifi.example");
      const handler = vi.fn();
      const request = new NextRequest(url, {
        method: "POST", headers: origin === null ? undefined : { origin },
      });
      const response = await withApi(handler)(request, {});
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["23505", 409, "VALIDATION_FAILED"],
    ["23514", 400, "VALIDATION_FAILED"],
    ["22P02", 400, "VALIDATION_FAILED"],
    ["42501", 403, "FORBIDDEN"],
    ["PT404", 404, "FORBIDDEN"],
    ["P0002", 404, "FORBIDDEN"],
    ["PT422", 422, "CONTENT_BLOCKED"],
    ["PT429", 429, "RATE_LIMITED"],
    ["42P01", 500, "INTERNAL"],
  ])("maps %s to %s and omits raw database details", async (code, status, problemCode) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const route = withApi(() => { throw { code, message: "raw SQL", details: "private data" }; });
    const response = await route(new NextRequest(url), {});
    const body = await response.text();
    const requestId = response.headers.get("x-request-id");
    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(JSON.parse(body)).toEqual({
      type: expect.stringMatching(/^\/errors\//), title: expect.any(String), status,
      code: problemCode, detail: expect.any(String), requestId,
    });
    expect(body).not.toMatch(/raw SQL|private data|stack/);
    if (status === 429) expect(response.headers.get("retry-after")).toBe("60");
    if (status === 500) expect(log).toHaveBeenCalledWith(JSON.stringify({
      level: "error", event: "api_error", code: "INTERNAL", route: "/api/v1/health",
      status: 500, requestId, userIdHash: null,
    }));
  });

  it("logs a returned error without including path parameters, query strings, or response data", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const handler = withApi(() => Response.json({ code: "private-code", detail: "private-detail" }, {
      status: 429, headers: { "Content-Type": "application/problem+json" },
    }));
    const response = await handler(new NextRequest("https://nifi.example/api/v1/novels/private-slug?key=private-value"), {});
    expect(await response.json()).toMatchObject({ code: "private-code" });
    expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      level: "warn", event: "api_error", code: "HTTP_429", route: "/api/v1/novels",
      status: 429, requestId: response.headers.get("x-request-id"), userIdHash: null,
    }));
  });

  it("uses the database delay for rate limiting when supplied in seconds", async () => {
    const route = withApi(() => { throw { code: "PT429", details: "15" }; });
    const response = await route(new NextRequest(url), {});
    expect(response.headers.get("retry-after")).toBe("15");
  });

  it("returns a validation problem when an input schema rejects data", async () => {
    const route = withApi(() => Response.json(z.number().parse("wrong type")));
    const response = await route(new NextRequest(url), {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
