import { beforeEach, expect, it, vi } from "vitest";
import { authorRequestFixtures } from "@/lib/contracts/fixtures/takedown";
import type { Actor } from "@/server/auth/get-actor";
import { createAuthorRequest, getMyAuthorRequest } from "@/server/services/author-requests";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const actor: Actor = { userId: "10000000-0000-4000-8000-000000000001", roles: ["reader"], aal: "aal1", bannedUntil: null };
const [pending] = authorRequestFixtures;

beforeEach(() => rpc.mockReset());

it("creates a request for the verified actor and reads the latest status", async () => {
  rpc.mockResolvedValueOnce({ data: pending }).mockResolvedValueOnce({ data: pending });
  expect(await createAuthorRequest(actor, { message: pending.message })).toEqual(pending);
  expect(await getMyAuthorRequest(actor)).toEqual(pending);
  expect(rpc.mock.calls).toEqual([
    ["submit_author_request", { p_actor: actor.userId, p_message: pending.message }],
    ["get_my_author_request", { p_actor: actor.userId }],
  ]);
});

it("returns null before a request exists", async () => {
  rpc.mockResolvedValueOnce({ data: null });
  expect(await getMyAuthorRequest(actor)).toBeNull();
});
