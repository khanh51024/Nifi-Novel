import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/get-actor";
import { explainContentStatus } from "@/server/services/content-status";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const id = "10000000-0000-4000-8000-000000000001";
const queueId = "10000000-0000-4000-8000-000000000003";
const actor: Actor = { userId: id, roles: ["author"], aal: "aal1", bannedUntil: null };

beforeEach(() => { rpc.mockReset(); });

describe("explainContentStatus", () => {
  it("attaches appeal information only to the rejection for the requested target", async () => {
    rpc.mockResolvedValue({ data: {
      visible: false, reasons: ["NOVEL_REJECTED", "CHAPTER_REJECTED"], canAppeal: true,
      lastDecision: { queueId, status: "rejected", reason: "Nội dung vi phạm", reviewerId: id, severity: 1 },
      reporterId: id,
    } });
    expect(await explainContentStatus(actor, { id, type: "chapter" })).toEqual({
      id, type: "chapter", visible: false, reasons: [
        { code: "NOVEL_REJECTED", reason: null, queueId: null, canAppeal: false },
        { code: "CHAPTER_REJECTED", reason: "Nội dung vi phạm", queueId, canAppeal: true },
      ],
    });
  });

  it("preserves rejected rating details after an appeal has been used", async () => {
    rpc.mockResolvedValue({ data: {
      visible: false, reasons: ["RATING_REJECTED"], canAppeal: false,
      lastDecision: { queueId, status: "rejected", reason: "Lý do" },
    } });
    expect(await explainContentStatus({ ...actor, aal: "aal2" }, { id, type: "rating" })).toMatchObject({
      reasons: [{ code: "RATING_REJECTED", queueId, canAppeal: false, reason: "Lý do" }],
    });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_staff_session: true });
  });
});
