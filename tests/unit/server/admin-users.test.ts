import { beforeEach, expect, it, vi } from "vitest";
import { adminUserFixtures } from "@/lib/contracts/fixtures/admin";
import type { Actor } from "@/server/auth/get-actor";
import { listAdminUsers } from "@/server/services/admin-users";

const { rpc, avatarUrl } = vi.hoisted(() => ({ rpc: vi.fn(), avatarUrl: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/server/db/public-client", () => ({ createPublicClient: () => ({
  storage: { from: () => ({ getPublicUrl: avatarUrl }) },
}) }));

const [first, second] = adminUserFixtures;
const actor: Actor = { userId: first.id, roles: ["admin"], aal: "aal2", bannedUntil: null };

beforeEach(() => vi.resetAllMocks());

it("uses the last returned user's complete key for the next page and resolves avatar paths", async () => {
  const older = { ...second, avatarUrl: null };
  const path = `${first.id}/avatar.webp`;
  const url = `https://storage.example/avatars/${path}`;
  avatarUrl.mockReturnValue({ data: { publicUrl: url } });
  rpc.mockResolvedValueOnce({ data: [{ ...first, avatarUrl: path }, older] }).mockResolvedValueOnce({ data: [older] });

  const head = await listAdminUsers(actor, { limit: 1 });
  expect(head.items).toEqual([{ ...first, avatarUrl: url }]);
  expect(head.nextCursor).toEqual(expect.any(String));
  const tail = await listAdminUsers(actor, { limit: 1, cursor: head.nextCursor! });
  expect(tail).toEqual({ items: [older], nextCursor: null });
  expect(rpc).toHaveBeenLastCalledWith("list_admin_users", expect.objectContaining({
    p_after_id: first.id, p_after_at: first.createdAt, p_limit: 1,
  }));
  expect(avatarUrl).toHaveBeenCalledExactlyOnceWith(path);
});
