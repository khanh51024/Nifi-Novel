import { describe, expect, it, vi } from "vitest";
import { notificationFixtures } from "@/lib/contracts/fixtures/notifications";
import { notificationListQuerySchema } from "@/lib/schemas/notifications";
import type { Actor } from "@/server/auth/get-actor";
import { rpc } from "@/server/db/rpc";
import { listNotifications } from "@/server/services/notifications";

vi.mock("@/server/db/rpc", () => ({ rpc: vi.fn() }));

const actor: Actor = {
  userId: "d27198b8-6f09-4c12-9812-188043c1065f", roles: ["reader"], aal: "aal1", bannedUntil: null,
};

describe("listNotifications", () => {
  it("skips invalid data, advances the cursor and retains timestamp precision", async () => {
    const [valid, invalid, remaining] = notificationFixtures;
    const createdAt = "2026-12-17T12:00:00.123456+00:00";
    const rpcMock = vi.mocked(rpc);
    rpcMock.mockResolvedValueOnce([valid, { ...invalid, type: "comment_reaction", data: null, createdAt }, remaining]);
    rpcMock.mockResolvedValueOnce([remaining]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const firstPage = await listNotifications(actor, notificationListQuerySchema.parse({ limit: 2 }));
    expect(firstPage.items).toEqual([valid]);
    expect(warn).toHaveBeenCalledExactlyOnceWith("Invalid notification row skipped");
    expect(firstPage.nextCursor).toEqual(expect.any(String));
    const nextPage = await listNotifications(actor, notificationListQuerySchema.parse({ cursor: firstPage.nextCursor }));
    expect(rpcMock).toHaveBeenLastCalledWith("list_notifications", {
      p_type: null, p_unread_only: false, p_after_id: invalid.id, p_after_created_at: createdAt, p_limit: 20,
    }, actor);
    expect(nextPage).toEqual({ items: [remaining], nextCursor: null });
  });

  it("removes extra data fields before returning a reply notification", async () => {
    const fixture = notificationFixtures.find(({ type }) => type === "comment_reply")!;
    vi.mocked(rpc).mockResolvedValueOnce([{ ...fixture, data: { body: "private" } }]);
    const { items } = await listNotifications(actor, notificationListQuerySchema.parse({}));
    expect(items).toEqual([fixture]);
  });
});
