import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/server/security/turnstile";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
  vi.stubEnv("APP_ORIGIN", "https://nifi.example:8443");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("verifyTurnstile", () => {
  it("posts the encoded form, and validates the hostname without the port", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, hostname: "nifi.example" }));
    expect(await verifyTurnstile("test-token", "192.0.2.1")).toBe(true);
    const [[url, init]] = fetchMock.mock.calls;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init).toMatchObject({ method: "POST", cache: "no-store", redirect: "error" });
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      secret: "test-secret", response: "test-token", remoteip: "192.0.2.1",
      idempotency_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it.each([
    { success: false, hostname: "nifi.example" },
    { success: "true", hostname: "nifi.example" },
    { success: true, hostname: "other.example" },
    { success: true },
  ])("rejects siteverify result %j", async (result) => {
    fetchMock.mockResolvedValueOnce(Response.json(result));
    expect(await verifyTurnstile("test-token")).toBe(false);
  });

  it("accepts Cloudflare testing-key results only on a loopback origin", async () => {
    const testing = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };
    fetchMock.mockResolvedValueOnce(Response.json(testing));
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX")).toBe(false);
    vi.stubEnv("APP_ORIGIN", "http://localhost:3100");
    fetchMock.mockResolvedValueOnce(Response.json(testing));
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX")).toBe(true);
    fetchMock.mockResolvedValueOnce(Response.json({ ...testing, success: false }));
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX")).toBe(false);
  });

  it("refuses a timeout or an HTTP error", async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal);
    fetchMock.mockImplementationOnce(async (_url, init) => {
      deadline.abort(new DOMException("deadline", "TimeoutError"));
      init?.signal?.throwIfAborted();
      return Response.json({ success: true, hostname: "nifi.example" });
    });
    expect(await verifyTurnstile("test-token")).toBe(false);
    expect(timeout).toHaveBeenCalledWith(5_000);
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, hostname: "nifi.example" }, { status: 503 }));
    expect(await verifyTurnstile("test-token")).toBe(false);
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000"])("allows a blank key on %s", async (origin) => {
    vi.stubEnv("APP_ORIGIN", origin);
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(await verifyTurnstile("")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed and logs only the configuration event outside loopback", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(verifyTurnstile("private-token")).rejects.toMatchObject({ kind: "INTERNAL" });
    expect(log.mock.calls).toEqual([["turnstile_not_configured"]]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
