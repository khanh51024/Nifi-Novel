import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getClaims, rpc, roles, signOut } = vi.hoisted(() => ({
  getClaims: vi.fn(), rpc: vi.fn(), roles: vi.fn(), signOut: vi.fn(),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({
  auth: { getClaims, signOut }, from: () => ({ select: () => ({ eq: roles }) }),
}) }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/services/feature-flags", () => ({ getPublicFeatureFlags: async () => ({ maintenance: false }) }));

const publicWrites: Readonly<Record<string, string>> = {
  "POST /auth/sign-in": "Creates the first session with credentials.",
  "POST /auth/sign-up": "Registers a new account before a session exists.",
  "POST /auth/password/forgot": "Starts account recovery before sign-in.",
  "POST /auth/password/reset": "Verifies a recovery token to establish the session before changing the password.",
  "POST /takedown-requests": "Accepts copyright notices from external rights holders.",
  "POST /novels/[slug]/view": "Counts views by anonymous readers, with deduplication.",
};

const methods = ["POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = (request: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
const modules = import.meta.glob<Partial<Record<(typeof methods)[number], Handler>>>(
  "../../../src/app/api/v1/**/route.ts", { eager: true },
);
const writes = Object.entries(modules).flatMap(([file, handlers]) => {
  const path = file.slice("../../../src/app/api/v1".length, -"/route.ts".length);
  return methods.flatMap((method) => {
    const handler = handlers[method];
    return typeof handler === "function" ? [{ name: `${method} ${path}`, path, method, handler }] : [];
  });
});

const origin = "https://novel.example.test";
const id = "40000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockReset().mockResolvedValue({ data: null, error: null });
  roles.mockReset().mockResolvedValue({ data: [{ role: "reader" }], error: null });
  signOut.mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockImplementation(() => { throw new Error("Rejected requests must not call an RPC"); });
});

it("lets a banned user end their verified local session", async () => {
  getClaims.mockResolvedValueOnce({ data: { claims: { sub: id, app_metadata: { banned_until: "infinity" } } } });
  const handler = modules["../../../src/app/api/v1/auth/sign-out/route.ts"].POST!;
  const response = await handler(new NextRequest(`${origin}/api/v1/auth/sign-out`, {
    method: "POST", headers: { Origin: origin },
  }), { params: Promise.resolve({}) });
  expect(response.status).toBe(200);
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
});

it.each([["aal1", undefined], ["aal2", true]] as const)(
  "only passes the staff comment-delete override for a verified aal2 claim (%s)", async (aal, staffSession) => {
    getClaims.mockResolvedValueOnce({ data: { claims: { sub: id, aal } } });
    roles.mockResolvedValueOnce({ data: [{ role: "moderator" }] });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const handler = modules["../../../src/app/api/v1/comments/[id]/route.ts"].DELETE!;
    const response = await handler(new NextRequest(`${origin}/api/v1/comments/${id}`, {
      method: "DELETE", headers: { Origin: origin },
    }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(204);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("delete_comment", {
      p_actor: id, p_comment: id, ...(staffSession && { p_staff_session: true }),
    });
  },
);
afterEach(() => vi.unstubAllEnvs());

it("discovers writes and keeps the public exceptions tied to live handlers", () => {
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.map(({ name }) => name)).toEqual(expect.arrayContaining(Object.keys(publicWrites)));
});

describe.each(writes)("$name", ({ name, path, method, handler }) => {
  function invoke(requestOrigin?: string) {
    const params: Record<string, string> = {};
    const urlPath = path.replace(/\[([^\]]+)\]/g, (_segment, key: string) => (params[key] = id));
    const request = new NextRequest(`${origin}/api/v1${urlPath}`, {
      method, headers: requestOrigin ? { Origin: requestOrigin } : {},
    });
    return handler(request, { params: Promise.resolve(params) });
  }

  it.each([["missing", undefined], ["foreign", "https://other.example.test"]] as const)(
    "rejects a %s Origin before checking the session",
    async (_label, requestOrigin) => {
      const response = await invoke(requestOrigin);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
      expect(getClaims).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  if (!Object.hasOwn(publicWrites, name)) {
    it("rejects a same-origin request without a verified session", async () => {
      const response = await invoke(origin);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
      expect(getClaims).toHaveBeenCalledOnce();
      expect(rpc).not.toHaveBeenCalled();
    });
  }
});
