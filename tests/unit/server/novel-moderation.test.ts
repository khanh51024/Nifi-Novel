import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queueFixtures } from "@/lib/contracts/fixtures/moderation";
import { aiGateway } from "@/server/ai";
import type { Actor } from "@/server/auth/get-actor";
import { moderateSubmittedContent, schedulePublicationModeration } from "@/server/moderation/ai-moderate";
import { listModQueue, publishModerationApproval } from "@/server/services/moderation";

const { after, rpc, download, copy, exists, createSignedUrls, revalidateTag, revalidatePath } = vi.hoisted(() => ({
  after: vi.fn(), rpc: vi.fn(), download: vi.fn(), copy: vi.fn(), exists: vi.fn(),
  createSignedUrls: vi.fn(),
  revalidateTag: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), after }));
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));
vi.mock("@/server/db/service-client", () => ({
  getServiceClient: () => ({ rpc, storage: { from: () => ({ download, copy, exists, createSignedUrls }) } }),
}));

const actor: Actor = { userId: "10000000-0000-4000-8000-000000000001", roles: ["author"], aal: "aal1", bannedUntil: null };
const queueId = "10000000-0000-4000-8000-000000000002";
const targetId = "10000000-0000-4000-8000-000000000003";
const hash = "a".repeat(64);
const coverPath = targetId + "/" + hash + ".webp";
const snapshot = { queueId, targetId, contentHash: hash, baseHash: null, before: null };
const chapter = { ...snapshot, targetType: "chapter", after: { title: "Chương một", content: "Nội dung" } };
const novel = {
  ...snapshot, targetType: "novel", after: {
    title: "Truyện", originalTitle: null, altTitles: ["Tên khác"], description: "Mô tả", coverPath, isMature: false,
  },
};
const effects = { novelId: targetId, slug: "truyen", chapterId: null, coverPath };

beforeEach(() => {
  vi.stubEnv("AI_MOCK", "1");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.clearAllMocks();
  rpc.mockReset();
  download.mockReset();
  copy.mockReset();
  exists.mockReset();
  createSignedUrls.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("publication moderation", () => {
  it("defers the AI call, and records the sampled hash and seed with a rejection", async () => {
    rpc.mockResolvedValueOnce({ data: [{ ...chapter, after: { ...chapter.after, content: "[[mock-reject]]" } }] })
      .mockResolvedValueOnce({ data: "rejected" });
    schedulePublicationModeration(actor, { chapterIds: [targetId] });
    expect(rpc).not.toHaveBeenCalled();
    const [[work]] = after.mock.calls;
    await work();
    expect(rpc).toHaveBeenNthCalledWith(1, "claim_publication_moderation", {
      p_actor: actor.userId, p_queue: null, p_revision: null, p_chapters: [targetId],
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "record_auto_moderation", {
      p_queue: queueId, p_decision: "reject",
      p_result: expect.objectContaining({ contentHash: hash, seed: expect.stringMatching(/^[a-f0-9]{32}$/), severity: 1 }),
    });
  });

  it("samples at most 3 sections and sends only the changes and short context for a revision", async () => {
    const gateway = vi.spyOn(aiGateway, "object");
    const long = "b".repeat(6_100);
    rpc.mockResolvedValueOnce({ data: [{ ...chapter, after: { ...chapter.after, content: long } }] })
      .mockResolvedValueOnce({ data: "manual" });
    await moderateSubmittedContent(actor, { chapterIds: [targetId] });
    const prompt = gateway.mock.calls[0][0].input.messages[0].content;
    expect(typeof prompt).toBe("string");
    const sections = JSON.parse(String(prompt).split("\n")[1]).sample as { text: string }[];
    expect(sections).toHaveLength(3);
    expect(sections.reduce((total, section) => total + section.text.length, 0)).toBeLessThanOrEqual(6_000);
    rpc.mockResolvedValueOnce({ data: [{
      ...chapter, baseHash: hash, before: { title: chapter.after.title, content: long + "\n\nNội dung cũ\n\nSau" },
      after: { title: chapter.after.title, content: long + "\n\n[[mock-reject]]\n\nSau" },
    }] }).mockResolvedValueOnce({ data: "rejected" });
    await moderateSubmittedContent(actor, { revisionId: queueId });
    const revision = String(gateway.mock.calls[1][0].input.messages[0].content);
    expect(revision).not.toContain(long);
    expect(revision).not.toContain("Nội dung cũ");
    expect(revision).toContain('"contextAfter":"Sau"');
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation", {
      p_queue: queueId, p_decision: "reject", p_result: expect.objectContaining({ baseHash: hash }),
    });
  });

  it.each(["invalid AI output", "unavailable cover"])("records error for %s", async (failure) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    if (failure === "invalid AI output") {
      vi.spyOn(aiGateway, "object").mockResolvedValueOnce({
        output: { decision: "approve" }, model: "mock", finishReason: "stop", inputTokens: 0,
        cachedTokens: 0, outputTokens: 0,
      });
    }
    download.mockResolvedValue({ data: null, error: new Error("unavailable") });
    rpc.mockResolvedValueOnce({ data: [failure === "unavailable cover" ? novel : chapter] })
      .mockResolvedValueOnce({ data: "manual" });
    await moderateSubmittedContent(actor, { queueId });
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation", {
      p_queue: queueId, p_decision: "error", p_result: expect.objectContaining({ contentHash: hash }),
    });
  });

  it("rejects a violating cover even when the text passes", async () => {
    const red = await sharp({ create: { width: 60, height: 90, channels: 3, background: "#ff0000" } }).png().toBuffer();
    download.mockResolvedValue({ data: new Blob([new Uint8Array(red)]), error: null });
    rpc.mockResolvedValueOnce({ data: [novel] }).mockResolvedValueOnce({ data: "rejected" });
    await moderateSubmittedContent(actor, { queueId });
    expect(download).toHaveBeenCalledWith(coverPath);
    expect(rpc).toHaveBeenLastCalledWith("record_auto_moderation", {
      p_queue: queueId, p_decision: "reject", p_result: expect.objectContaining({ severity: 1, contentHash: hash }),
    });
  });

  it("publishes automatically approved work and tolerates concurrent cover copies", async () => {
    rpc.mockResolvedValueOnce({ data: [chapter] }).mockResolvedValueOnce({ data: "approved" })
      .mockResolvedValueOnce({ data: { ...effects, chapterId: targetId, coverPath: null } });
    await moderateSubmittedContent(actor, { chapterIds: [targetId] });
    expect(revalidateTag).toHaveBeenCalledWith("chapter:" + targetId, { expire: 0 });

    copy.mockResolvedValue({ error: new Error("already copied") });
    exists.mockResolvedValue({ data: true });
    rpc.mockResolvedValueOnce({ error: null });
    await publishModerationApproval(queueId, effects);
    expect(copy).toHaveBeenCalledWith(coverPath, coverPath, { destinationBucket: "covers" });
    expect(rpc).toHaveBeenLastCalledWith("finish_moderation_cover", {
      p_queue: queueId, p_novel: targetId, p_path: coverPath,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/api/v1/novels");
  });

  it("refreshes the catalog even if the cover is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    copy.mockResolvedValue({ error: new Error("draft missing") });
    exists.mockResolvedValue({ data: false });
    await expect(publishModerationApproval(queueId, effects)).resolves.toBeUndefined();
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidateTag).toHaveBeenCalledWith("novel:" + targetId, { expire: 0 });
  });

  it("returns signed staff previews and keeps storage keys out of the response", async () => {
    const previewUrl = "http://localhost:54321/storage/v1/object/sign/cover-preview";
    const before = { title: "Trước", description: "Mô tả cũ", content: null, coverPath: null };
    const revised = { ...before, title: "Sau", coverPath };
    rpc.mockResolvedValue({
      data: [{ ...queueFixtures[0], target: {
        ...queueFixtures[0].target, author: null, sticker: null, coverPath,
        revision: { before, after: revised },
      } }],
    });
    createSignedUrls.mockResolvedValue({ data: [{ path: coverPath, signedUrl: previewUrl }], error: null });
    const result = await listModQueue({ ...actor, roles: ["moderator"], aal: "aal2" }, { status: "pending", limit: 10 });
    expect(createSignedUrls).toHaveBeenCalledExactlyOnceWith([coverPath], 600);
    expect(result.items[0].target).toMatchObject({
      coverPreviewUrl: previewUrl,
      revision: { before: { title: "Trước", coverPreviewUrl: null }, after: { title: "Sau", coverPreviewUrl: previewUrl } },
    });
    expect(JSON.stringify(result)).not.toContain(coverPath);
  });
});
