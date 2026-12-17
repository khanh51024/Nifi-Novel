import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { moderateText } from "@/server/moderation/ai-moderate";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

afterEach(() => vi.unstubAllEnvs());

it("records the AI verdict against the saved review and its exact timestamp", async () => {
  vi.stubEnv("AI_MOCK", "1");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  rpc.mockResolvedValueOnce({ data: "manual", error: null });
  const targetId = "40000000-0000-4000-8000-000000000001";
  const text = "Một nhận xét tiếng Việt";
  const updatedAt = "2026-12-18T00:01:02.345678+00:00";

  await moderateText({ targetType: "rating", targetId, text, updatedAt });

  expect(rpc).toHaveBeenCalledExactlyOnceWith("record_auto_moderation_target", {
    p_target_type: "rating",
    p_target: targetId,
    p_decision: "approve",
    p_result: {
      bodyHash: createHash("sha256").update(text).digest("hex"),
      updatedAt,
      category: "none",
      severity: 0,
      reason: expect.any(String),
    },
  });
});
