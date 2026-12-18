import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTakedown, decideTakedown } from "@/server/services/takedown";
import type { Actor } from "@/server/auth/get-actor";

const { rpc, revalidateTag, verifyTurnstile } = vi.hoisted(() => ({
  rpc: vi.fn(), revalidateTag: vi.fn(), verifyTurnstile: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/security/turnstile", () => ({ verifyTurnstile }));

const origin = "https://nifi.example";
const id = "10000000-0000-4000-8000-000000000001";
const request = new Request(origin, { headers: { "x-forwarded-for": "bad, ::ffff:192.0.2.1" } });
const input = {
  name: "Claimant", email: "CLAIMANT@example.test", url: `${origin}/truyen/novel/chuong-1`,
  novelId: id, description: "Copyright claim description", truthConfirmed: true as const, turnstileToken: "token",
};
const actor: Actor = { userId: id, roles: ["moderator"], aal: "aal2", bannedUntil: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("VERCEL", "");
  verifyTurnstile.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe("takedown service", () => {
  it("checks Turnstile before the IP bucket and derives the target slug from the URL", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: id });
    expect(await createTakedown(request, input)).toEqual({ id });
    expect(verifyTurnstile).toHaveBeenCalledWith("token", "192.0.2.1");
    expect(verifyTurnstile.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
    expect(rpc.mock.calls).toEqual([
      ["check_public_rate_limit", {
        p_bucket: "takedown", p_window: 3600, p_limit: 10, p_key_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }],
      ["create_takedown", {
        p_name: input.name, p_email: "claimant@example.test", p_url: input.url,
        p_description: input.description, p_sworn: true, p_slug: "novel",
      }],
    ]);
  });

  it("leaves other same-site paths for staff to identify", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: id });
    await createTakedown(request, { ...input, url: `${origin}/tim-kiem` });
    expect(rpc).toHaveBeenLastCalledWith("create_takedown", expect.objectContaining({ p_slug: null }));
  });

  it("stops when the IP bucket is exhausted", async () => {
    rpc.mockResolvedValueOnce({ data: false });
    await expect(createTakedown(request, input)).rejects.toMatchObject({ kind: "RATE_LIMITED" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("expires the catalog tags after a committed removal", async () => {
    rpc.mockResolvedValueOnce({ data: { novelId: id, slug: "novel" } });
    await decideTakedown(actor, id, { remove: true, novelId: null, note: "Copyright" });
    expect(revalidateTag.mock.calls).toEqual(expect.arrayContaining([
      [`novel:${id}`, { expire: 0 }], ["novel-slug:novel", { expire: 0 }], [`toc:${id}`, { expire: 0 }],
    ]));
    revalidateTag.mockClear();
    rpc.mockResolvedValueOnce({ data: null });
    await decideTakedown(actor, id, { remove: false, novelId: null, note: "Dismissed" });
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
