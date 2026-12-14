import { describe, expect, it } from "vitest";
import { createGlossaryMatcher, type Term } from "@/server/glossary/matcher";

function term(source: string, target: string, options: Partial<Term> = {}): Term {
  return { source, target, scope: "novel", aliases: [], priority: 0, ...options };
}

describe("glossary matcher", () => {
  it("uses the longest non-overlapping match and word boundaries for Latin terms", () => {
    const match = createGlossaryMatcher([
      term("Mana", "Ma lực", { priority: 100 }), term("Mana Core", "Lõi Mana"),
      term("Core shard", "Mảnh lõi"), term("shard", "Mảnh"),
    ], (value) => value.normalize("NFC"));
    expect(match("Manatee uses MANA CORE shard").map(({ term }) => term.target)).toEqual(["Lõi Mana", "Mảnh"]);
  });

  it("recognizes adjacent CJK terms and aliases, favoring priority within a scope", () => {
    const match = createGlossaryMatcher([
      term("林动", "Lâm Động", { aliases: ["小林"], priority: 20 }),
      term("林", "Lâm"), term("林震", "Lâm Chấn", { aliases: ["小林"], priority: 10 }),
      term("林动", "Tên toàn cục", { scope: "global", priority: 100 }),
    ], (value) => value);
    expect(match("林动与小林").map(({ source, term }) => [source, term.target]))
      .toEqual([["林动", "Lâm Động"], ["小林", "Lâm Động"]]);
  });
});
