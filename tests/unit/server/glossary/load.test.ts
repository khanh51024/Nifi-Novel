import { expect, it, vi } from "vitest";
import { loadGlossary } from "@/server/glossary/load";
import type { GlossaryMatcher, GlossaryProfile } from "@/server/glossary/matcher";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const novelId = "novel-with-two-readers";
const terms = [
  { source: "Mana", target: "Năng lượng", aliases: ["Aether"], scope: "novel", priority: 100 },
  { source: "Aether Core", target: "Lõi năng lượng", aliases: [], scope: "genre", priority: 100 },
  { source: "Shield", target: "Khiên", aliases: [], scope: "global", priority: 100 },
];
const normalize = (text: string) => text.normalize("NFC");
const targets = (match: GlossaryMatcher) => match("Aether Core and Mana Shield").map(({ term }) => term.target);

it("prioritizes private matches over shared phrases and aliases without leaking across readers", async () => {
  rpc.mockImplementation(async (_name, { p_known }) => ({
    data: { fingerprint: "shared-v1", terms: p_known === "shared-v1" ? null : terms },
  }));
  const first: GlossaryProfile = { enabled: true, useSharedGlossary: true, terms: [{ source: "aether", target: "Linh khí" }] };
  const second: GlossaryProfile = { enabled: true, useSharedGlossary: false, terms: [{ source: "Core", target: "Hạch" }] };
  const [firstMatch, secondMatch] = await Promise.all([
    loadGlossary(novelId, "reader-a", false, normalize, first),
    loadGlossary(novelId, "reader-b", false, normalize, second),
  ]);

  expect(targets(firstMatch)).toEqual(["Linh khí", "Năng lượng", "Khiên"]);
  expect(targets(secondMatch)).toEqual(["Hạch"]);
  expect(targets(await loadGlossary(novelId, "reader-b", false, normalize, { ...second, enabled: false })))
    .toEqual(["Lõi năng lượng", "Năng lượng", "Khiên"]);
  expect(targets(await loadGlossary(novelId, "reader-c", false, normalize)))
    .toEqual(["Lõi năng lượng", "Năng lượng", "Khiên"]);
  expect(rpc).toHaveBeenLastCalledWith("translation_glossary", {
    p_novel: novelId, p_actor: "reader-c", p_staff_session: false, p_known: "shared-v1",
  });
  expect(targets(firstMatch)).toEqual(["Linh khí", "Năng lượng", "Khiên"]);
});
