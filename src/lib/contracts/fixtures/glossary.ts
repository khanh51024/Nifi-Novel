import type { GlossaryTerm } from "../glossary";

const termSamples = [
  { sourceTerm: "林动", targetTerm: "Lâm Động", termType: "person", status: "approved" },
  { sourceTerm: "青山", targetTerm: "Thanh Sơn", termType: "place", status: "approved" },
  { sourceTerm: "青云门", targetTerm: "Thanh Vân Môn", termType: "sect", status: "proposed" },
  { sourceTerm: "飞星诀", targetTerm: "Phi Tinh Quyết", termType: "skill", status: "approved" },
  { sourceTerm: "Mana Core", targetTerm: "Lõi Mana", termType: "item", status: "approved" },
  { sourceTerm: "筑基", targetTerm: "Trúc Cơ", termType: "realm", status: "approved" },
  { sourceTerm: "灵气", targetTerm: "Linh khí", termType: "other", status: "proposed" },
  { sourceTerm: "林动", targetTerm: "Lâm Đông", termType: "person", status: "rejected" },
  { sourceTerm: "Mana Core", targetTerm: "Hạch Mana", termType: "item", status: "superseded" },
  { sourceTerm: "云海", targetTerm: "Vân Hải", termType: "place", status: "approved" },
  { sourceTerm: "御剑", targetTerm: "Ngự Kiếm", termType: "skill", status: "proposed" },
  { sourceTerm: "金丹", targetTerm: "Kim Đan", termType: "realm", status: "approved" },
] satisfies Pick<GlossaryTerm, "sourceTerm" | "targetTerm" | "termType" | "status">[];

const termId = (number: number) => `32000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

export const glossaryTermFixtures: GlossaryTerm[] = termSamples.map((sample, index) => ({
  ...sample,
  id: termId(index + 1),
  glossaryId: "32000000-0000-4001-8000-000000000001",
  aliases: index === 0 ? ["小林"] : [],
  replacesTermId: index === 4 ? termId(9) : null,
  proposedBy: index === 8 ? null : { username: "bandoc", displayName: "Bạn đọc mẫu" },
  note: index === 7 ? "Giữ cách dịch đã dùng trong các chương trước." : null,
  priority: index === 0 ? 90 : 50,
  createdAt: "2026-12-08T09:00:00Z",
  decidedAt: sample.status === "proposed" ? null : "2026-12-08T10:00:00Z",
}));
