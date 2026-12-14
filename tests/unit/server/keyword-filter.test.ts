import { describe, expect, it, vi } from "vitest";
import { compileKeywordFilter, filterKeywords } from "@/server/moderation/keyword-filter";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

describe("keyword filter", () => {
  it("normalizes Vietnamese, keeps word boundaries and retains both severities", () => {
    const find = compileKeywordFilter([
      { term: "cấm", matchType: "word", severity: "block" },
      { term: "từ cấm", matchType: "word", severity: "review" },
      { term: "đỏ", matchType: "substring", severity: "review" },
    ]);
    expect(find("TỪ CẤM màu ĐO\u0309")).toEqual([
      { term: "cấm", severity: "block" }, { term: "từ cấm", severity: "review" },
      { term: "đỏ", severity: "review" },
    ]);
    expect(find("cấmđỏ")).toEqual([{ term: "đỏ", severity: "review" }]);
  });

  it("folds accents when enabled", () => {
    const find = compileKeywordFilter([{ term: "đỏ", matchType: "word", severity: "block" }], true);
    expect(find("MÀU DO")).toEqual([{ term: "đỏ", severity: "block" }]);
  });

  it("shares a rule load across calls and delegates regex to PostgreSQL", async () => {
    rpc.mockImplementation(async (name: string) => name === "get_keyword_rules"
      ? { data: { hasRegex: true, terms: [{ term: "alert", matchType: "word", severity: "review" }] } }
      : { data: [{ term: "\\mpattern\\M", severity: "block" }] });
    const [first, second] = await Promise.all([filterKeywords("alert pattern"), filterKeywords("pattern")]);
    expect(first).toMatchObject({ blocked: true, suspicious: true });
    expect(second).toMatchObject({ blocked: true, suspicious: false });
    expect(rpc.mock.calls.filter(([name]) => name === "get_keyword_rules")).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith("match_keyword_regex", { p_text: "alert pattern" });
  });
});
