import { describe, expect, it, vi } from "vitest";
import {
  decideTerm, decodeGlossaryCursor, deleteTerm, getNovelGlossary, importTerms, listTerms,
  pageByCreation, parseTermsCsv, proposeTerm,
} from "@/server/services/glossary";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));

const header = "source_term,target_term,term_type,aliases,priority,note";

it.each([["aal1", false], ["aal2", true]] as const)(
  "forwards the %s session to every staff-aware glossary RPC",
  async (aal, staffSession) => {
    const id = "a1000000-0000-4000-8000-000000000001";
    const actor = { userId: id, roles: ["moderator" as const], aal, bannedUntil: null };
    rpc.mockReset()
      .mockResolvedValueOnce({ data: { glossaryId: id, sourceLang: "en", version: 1 } })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: { id, glossaryId: id, status: "approved" } })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { inserted: 0, skipped: 0, errors: [] } });

    await getNovelGlossary("truyen-mau", actor);
    await listTerms(id, { limit: 20 }, actor);
    await proposeTerm(id, { sourceTerm: "Name", targetTerm: "Tên", termType: "person", aliases: [], priority: 50 }, actor);
    await decideTerm(id, { decision: "approved" }, actor);
    await deleteTerm(id, actor);
    await importTerms(id, new Request("https://nifi.example", {
      method: "POST", headers: { "content-type": "text/csv" }, body: header,
    }), actor);

    expect(rpc.mock.calls.map(([name, args]) => [name, args.p_staff_session])).toEqual([
      ["get_novel_glossary", staffSession], ["list_novel_terms", staffSession],
      ["propose_term", staffSession], ["decide_term", staffSession],
      ["delete_term", staffSession], ["import_terms", staffSession],
    ]);
    expect(rpc).toHaveBeenNthCalledWith(1, "get_novel_glossary", {
      p_actor: id, p_slug: "truyen-mau", p_staff_session: staffSession,
    });
  },
);

describe("glossary CSV", () => {
  it("normalizes Unicode and reads BOM, escaped quotes, aliases and multiline fields", () => {
    const data = parseTermsCsv(`\uFEFF${header}\r\nNguo\u031b\u031b,\"Bản, dịch\",person,\"GD|BH\",80,\"dòng 1\r\ndòng \"\"2\"\"\"\r\n`);
    expect(data).toEqual({
      rows: [{
        line: 2, sourceTerm: "Nguo\u031b\u031b".normalize("NFC"), targetTerm: "Bản, dịch",
        termType: "person", aliases: ["GD", "BH"], priority: 80, note: 'dòng 1\ndòng "2"',
      }],
      errors: [],
    });
  });

  it("reports physical lines after multiline records and recovers from an unterminated field", () => {
    const data = parseTermsCsv(`${header}\na,b,,,,\"dòng 1\ndòng 2\"\ninvalid\n\"unclosed\nc,d,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([2, 6]);
    expect(data.errors.map(({ line }) => line)).toEqual([4, 5]);
  });

  it("recovers a quoted row after a malformed multiline field", () => {
    const data = parseTermsCsv(`${header}\n"unclosed\n"quoted",translated,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([3]);
    expect(data.errors.map(({ line }) => line)).toEqual([2]);
  });

  it("rejects formula-prefixed cells and individual aliases while keeping valid rows", () => {
    const data = parseTermsCsv(`${header}\na,=cmd,,,,\nb,c,,alias| @bad,,\nd,e,,,,\n`);
    expect(data.rows.map(({ line }) => line)).toEqual([4]);
    expect(data.errors.map(({ line }) => line)).toEqual([2, 3]);
  });

  it("accepts exactly 2000 data records and rejects a 2001st record", () => {
    const csv = `${header}\n${"a,b,,,,\n".repeat(2000)}`;
    expect(parseTermsCsv(csv).rows).toHaveLength(2000);
    expect(() => parseTermsCsv(csv + "c,d,,,,\n"))
      .toThrow(expect.objectContaining({ kind: "VALIDATION_FAILED" }));
  });
});

it("retains the sub-millisecond timestamp of the final included record in the keyset", () => {
  const records = [
    { id: "a1000000-0000-4000-8000-000000000001", createdAt: "2026-12-08T09:00:00.001235+00:00" },
    { id: "a1000000-0000-4000-8000-000000000002", createdAt: "2026-12-08T09:00:00.001234+00:00" },
  ];
  const page = pageByCreation(records, 1);
  expect(page.items).toEqual(records.slice(0, 1));
  expect(decodeGlossaryCursor(page.nextCursor ?? undefined)).toEqual(records[0]);
});
