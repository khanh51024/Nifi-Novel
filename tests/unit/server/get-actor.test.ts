import { AuthSessionMissingError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getActor, requireActor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { withApi } from "@/server/http/with-api";

const { createServerSupabaseClient, getServiceClient } = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  getServiceClient: vi.fn(),
}));

vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));

const userId = "8c47e127-9e2b-499f-8e7e-3396b99fb5dd";
const getClaims = vi.fn();
const eq = vi.fn();
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));
const invokeRpc = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  createServerSupabaseClient.mockResolvedValue({ auth: { getClaims }, from });
  getServiceClient.mockReturnValue({ rpc: invokeRpc });
  getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal2" } }, error: null });
  eq.mockResolvedValue({ data: [{ role: "reader" }, { role: "moderator" }], error: null });
});

describe("requireActor", () => {
  it("uses the verified subject to look up the user's roles", async () => {
    await expect(requireActor({ aal2: true, roles: ["admin", "moderator"] })).resolves.toEqual({
      userId, roles: ["reader", "moderator"], aal: "aal2", bannedUntil: null,
    });
    expect(from).toHaveBeenCalledWith("user_roles");
    expect(select).toHaveBeenCalledWith("role");
    expect(eq).toHaveBeenCalledWith("user_id", userId);
  });

  it("rejects missing sessions before looking up roles", async () => {
    getClaims.mockResolvedValue({ data: null, error: new AuthSessionMissingError() });
    await expect(getActor()).resolves.toBeNull();
    await expect(requireActor()).rejects.toMatchObject({ kind: "UNAUTHENTICATED" });
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects a session without aal2 for an MFA-protected route", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal1" } }, error: null });
    await expect(requireActor({ aal2: true })).rejects.toMatchObject({ kind: "MFA_REQUIRED" });
  });

  it("uses the database roles even when JWT metadata claims a role", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: userId, aal: "aal2", app_metadata: { roles: ["admin"] } } } });
    await expect(requireActor({ roles: ["admin"] })).rejects.toMatchObject({ kind: "FORBIDDEN" });
  });

  it.each(["infinity", "2999-12-31T00:00:00Z"])("rejects a signed ban through %s", async (bannedUntil) => {
    getClaims.mockResolvedValue({ data: { claims: { sub: userId, app_metadata: { banned_until: bannedUntil } } } });
    await expect(requireActor()).rejects.toMatchObject({ kind: "ACCOUNT_BANNED" });
  });

  it("ignores user-editable metadata and allows expired bans", async () => {
    getClaims.mockResolvedValue({ data: { claims: {
      sub: userId,
      app_metadata: { banned_until: "2000-01-01T00:00:00+00:00" },
      user_metadata: { banned_until: "infinity" },
    } } });
    await expect(requireActor()).resolves.toMatchObject({ bannedUntil: "2000-01-01T00:00:00+00:00" });
  });
});

describe("rpc", () => {
  const origin = "https://nifi.example";
  const request = new NextRequest(`${origin}/api/v1/settings`, { method: "PATCH", headers: { origin } });
  const route = withApi(async (_request, { actor }) => {
    if (!actor) throw new Error("Missing actor on authenticated route");
    const data = await rpc("update_settings", { p_actor: "spoofed", p_theme: "dark" }, actor);
    return Response.json(data);
  }, { auth: true });

  beforeEach(() => vi.stubEnv("APP_ORIGIN", origin));
  afterEach(() => vi.unstubAllEnvs());

  it("uses the verified actor from withApi and overrides any supplied p_actor", async () => {
    invokeRpc.mockResolvedValue({ data: { ok: true }, error: null });
    const response = await route(request, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(invokeRpc).toHaveBeenCalledWith("update_settings", { p_actor: userId, p_theme: "dark" });
    expect(getClaims).toHaveBeenCalledOnce();
    expect(from).toHaveBeenCalledOnce();
  });

  it("rejects an unauthenticated write before calling the service client", async () => {
    getClaims.mockResolvedValue({ data: null });
    const response = await route(request, {});
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(getServiceClient).not.toHaveBeenCalled();
  });
});
