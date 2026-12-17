import { beforeEach, expect, it, vi } from "vitest";
import { modReportFixtures, modUserProfileFixture, queueFixtures } from "@/lib/contracts/fixtures/moderation";
import type { Actor } from "@/server/auth/get-actor";
import { getModUser, listModQueue, listModReports } from "@/server/services/moderation";

const { rpc, getPublicUrl } = vi.hoisted(() => ({ rpc: vi.fn(), getPublicUrl: vi.fn() }));
vi.mock("@/server/db/rpc", () => ({ rpc }));
vi.mock("@/server/db/public-client", () => ({
  createPublicClient: () => ({
    storage: { from: (bucket: string) => ({ getPublicUrl: (path: string) => getPublicUrl(bucket, path) }) },
  }),
}));

const staff: Actor = {
  userId: modUserProfileFixture.user.id, roles: ["moderator"], aal: "aal2", bannedUntil: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  getPublicUrl.mockImplementation((bucket, path) => ({ data: { publicUrl: `https://storage.example/${bucket}/${path}` } }));
});

it("converts sticker and avatar paths to public URLs in moderation previews", async () => {
  const report = modReportFixtures.find(({ target }) => target.sticker !== null)!;
  rpc.mockResolvedValue([{
    ...report, reporter: { ...report.reporter, avatarUrl: "reporter.webp" },
    target: { ...report.target, sticker: { ...report.target.sticker, url: "pack/1.webp" } },
  }]);
  const result = await listModReports(staff, { limit: 20 });
  expect(result.items[0]).toMatchObject({
    reporter: { avatarUrl: "https://storage.example/avatars/reporter.webp" },
    target: { sticker: { url: "https://storage.example/stickers/pack/1.webp" } },
  });
});

it("rejects malformed RPC data before constructing a queue cursor", async () => {
  rpc.mockResolvedValue([{ ...queueFixtures[0], priority: 999 }]);
  await expect(listModQueue(staff, { status: "pending", limit: 1 })).rejects.toThrow();
});

it("projects profile fields and keeps the indefinite ban value", async () => {
  rpc.mockResolvedValue({
    ...modUserProfileFixture,
    user: { ...modUserProfileFixture.user, bannedUntil: "infinity", email: "private@example.test" },
  });
  const profile = await getModUser(staff, modUserProfileFixture.user.id);
  expect(profile.user.bannedUntil).toBe("infinity");
  expect(profile.user).not.toHaveProperty("email");
});
