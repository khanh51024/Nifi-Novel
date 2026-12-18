import { describe, expect, it } from "vitest";
import { chapterFingerprint, simhash } from "@/server/moderation/simhash";

function distance(left: bigint, right: bigint) {
  let bits = left ^ right;
  let count = 0;
  while (bits) {
    bits &= bits - BigInt(1);
    count++;
  }
  return count;
}

describe("chapter fingerprints", () => {
  const paragraph = "Người gác cổng thắp đèn khi trời tối. Bên kia con đường, đoàn khách chờ qua sông. "
    + "Tiếng chuông xa vang giữa rừng và chiếc thuyền men theo bờ đá. "
    + "Mọi người mang sách đến căn nhà nhỏ để hỏi về chuyến đi ngày mai.";

  it("normalizes case and accents for SimHash and keeps a separate exact hash", () => {
    expect(distance(simhash(paragraph), simhash(paragraph.normalize("NFD").toUpperCase()))).toBe(0);
    expect(chapterFingerprint(paragraph)).toEqual(chapterFingerprint(paragraph));
    expect(chapterFingerprint("abc").content_hash).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("keeps a small edit in a longer chapter within three bits", () => {
    const chapter = paragraph.repeat(12);
    expect(distance(simhash(chapter), simhash(chapter.replace("bờ đá", "bờ cát")))).toBeLessThanOrEqual(3);
  });

  it("uses Han bigrams even where there are no spaces", () => {
    const text = "山間的小村落裡住著很多熱心的人。他們常在初春沿著河流去尋找新鮮的食物。".repeat(8);
    expect(distance(simhash(text), simhash(text.replace("初春", "春天")))).toBeLessThanOrEqual(3);
    expect(distance(simhash(text), simhash("電腦科學研究團隊正在分析軟體系統的演算法和資料結構。"))).toBeGreaterThan(15);
  });

  it("separates unrelated chapters and represents the result as a signed bigint for Postgres", () => {
    const other = "A spacecraft drifted past Jupiter while technicians recalibrated its antenna and cooling system.";
    expect(distance(simhash(paragraph), simhash(other))).toBeGreaterThan(15);
    expect(BigInt(chapterFingerprint(other).simhash)).toBe(BigInt.asIntN(64, simhash(other)));
  });
});
