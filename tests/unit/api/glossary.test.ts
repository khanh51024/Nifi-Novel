import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/v1/glossaries/[id]/terms/route";
import { POST as importCsv } from "@/app/api/v1/glossaries/[id]/import/route";
import { GET as getNovelGlossary } from "@/app/api/v1/novels/[slug]/glossary/route";
import { POST as decide } from "@/app/api/v1/terms/[id]/decision/route";
import { DELETE } from "@/app/api/v1/terms/[id]/route";

const { rpc, getClaims } = vi.hoisted(() => ({ rpc: vi.fn(), getClaims: vi.fn() }));
vi.mock("@/server/services/feature-flags", () => ({
  getPublicFeatureFlags: async () => ({ maintenance: false, giphy: true }),
}));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("@/server/db/service-client", () => ({ getServiceClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "reader" }] }) }) }),
  }),
}));

const id = "a2000000-0000-4000-8000-000000000001";
const reader = "a2000000-0000-4000-8000-000000000002";
const owner = "a2000000-0000-4000-8000-000000000003";
const route = { params: Promise.resolve({ id }) };
const header = "source_term,target_term,term_type,aliases,priority,note\n";
const origin = "https://nifi.example";

function request(path: string, method = "GET", body?: string, contentType = "application/json") {
  return new NextRequest(`${origin}/api/v1${path}`, {
    method, body, headers: { origin, "content-type": contentType },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", origin);
  getClaims.mockResolvedValue({ data: { claims: { sub: reader } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("glossary API", () => {
  it("looks up the glossary by novel slug and keeps the response private", async () => {
    const slug = "truyen-mau";
    getClaims.mockResolvedValueOnce({ data: null });
    const data = { glossaryId: null, sourceLang: "en", version: null };
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data });
    const response = await getNovelGlossary(request(`/novels/${slug}/glossary`), {
      params: Promise.resolve({ slug }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(data);
    expect(rpc).toHaveBeenLastCalledWith("get_novel_glossary", {
      p_slug: slug, p_actor: null, p_staff_session: false,
    });
  });

  it("returns 404 for an invisible novel", async () => {
    const slug = "truyen-rieng";
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ error: { code: "PT404" } });
    const response = await getNovelGlossary(request(`/novels/${slug}/glossary`), {
      params: Promise.resolve({ slug }),
    });
    expect(response.status).toBe(404);
  });

  it.each([[reader, "proposed"], [owner, "approved"]])("returns the RPC status for %s", async (sub, status) => {
    getClaims.mockResolvedValueOnce({ data: { claims: { sub } } });
    rpc.mockResolvedValueOnce({ data: { id, glossaryId: id, status } });
    const response = await POST(request(`/glossaries/${id}/terms`, "POST", JSON.stringify({
      sourceTerm: "Gốc", targetTerm: "Dịch", priority: 75, aliases: ["B"],
    })), route);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ status });
    expect(rpc).toHaveBeenCalledWith("propose_term", expect.objectContaining({
      p_actor: sub, p_priority: 75, p_aliases: ["B"],
    }));
  });

  it("bypasses the RPC on extra input fields", async () => {
    const response = await POST(request(`/glossaries/${id}/terms`, "POST", '{"sourceTerm":"a","targetTerm":"b","status":"approved"}'), route);
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns 403 when a reader attempts to delete someone else's proposal", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "PT403", details: "database detail" } });
    const response = await DELETE(request(`/terms/${id}`, "DELETE"), route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
  });

  it("uses separate cache headers for the anonymous and authenticated views", async () => {
    getClaims.mockResolvedValueOnce({ data: null });
    rpc.mockImplementation(async (name) => ({ data: name === "check_public_rate_limit" ? true : [] }));
    const path = `/glossaries/${id}/terms`;
    const guest = await GET(request(path), route);
    const member = await GET(request(path), route);
    expect(guest.headers.get("cache-control")).toBe("public, s-maxage=30");
    expect(guest.headers.get("vary")).toMatch(/Cookie/i);
    expect(member.headers.get("cache-control")).toBe("private, no-store");
    expect(await guest.json()).toEqual({ items: [], nextCursor: null });
  });

  it("limits signed-in readers per account and guests per IP", async () => {
    rpc.mockImplementation(async (name) => ({ data: name === "check_public_rate_limit" ? true : [] }));
    await GET(request(`/glossaries/${id}/terms`), route);
    expect(rpc).toHaveBeenCalledWith("check_public_rate_limit", expect.objectContaining({
      p_bucket: "glossary-user", p_limit: 90,
    }));
    rpc.mockClear();
    getClaims.mockResolvedValueOnce({ data: null });
    await GET(request(`/glossaries/${id}/terms`), route);
    expect(rpc).toHaveBeenCalledWith("check_public_rate_limit", expect.objectContaining({
      p_bucket: "catalog", p_limit: 30,
    }));
    rpc.mockResolvedValueOnce({ data: false });
    expect((await GET(request(`/glossaries/${id}/terms`), route)).status).toBe(429);
  });

  it("rejects non-approved filters for a guest when PostgreSQL denies the view", async () => {
    getClaims.mockResolvedValueOnce({ data: null });
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ error: { code: "PT403" } });
    const response = await GET(request(`/glossaries/${id}/terms?status=proposed`), route);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("validates decisions and maps manager denials", async () => {
    const path = `/terms/${id}/decision`;
    const invalid = await decide(request(path, "POST", '{"decision":"superseded"}'), route);
    expect(invalid.status).toBe(400);
    rpc.mockResolvedValueOnce({ error: { code: "PT403" } }).mockResolvedValueOnce({ data: null });
    expect((await decide(request(path, "POST", '{"decision":"approved"}'), route)).status).toBe(403);
    expect((await decide(request(path, "POST", '{"decision":"rejected","note":"Trùng"}'), route)).status).toBe(204);
    expect(rpc).toHaveBeenLastCalledWith("decide_term", expect.objectContaining({ p_approve: false, p_note: "Trùng" }));
  });

  it("enforces both CSV limits before trying to import", async () => {
    const path = `/glossaries/${id}/import`;
    const tooManyRows = await importCsv(request(path, "POST", header + "a,b,,,,\n".repeat(2001), "text/csv"), route);
    const tooManyBytes = await importCsv(request(path, "POST", header + "ế".repeat(175000), "text/csv"), route);
    expect(tooManyRows.status).toBe(400);
    expect(await tooManyRows.json()).toMatchObject({ code: "VALIDATION_FAILED", detail: expect.stringContaining("2.000") });
    expect(tooManyBytes.status).toBe(400);
    expect(await tooManyBytes.json()).toMatchObject({ code: "VALIDATION_FAILED", detail: expect.stringContaining("512 KB") });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes a CSV containing exactly 2000 rows and 512 KB to the batch RPC", async () => {
    const rows = Array.from({ length: 2000 }, (_, index) => `Nguon ${index},Dich,,,,`);
    const csv = header + rows.join("\n");
    // Distribute UTF-8 padding across notes without exceeding the per-field limit.
    const extraBytes = 512 * 1024 - Buffer.byteLength(csv);
    const note = "ế".repeat(Math.floor(extraBytes / (3 * rows.length)));
    const remainingBytes = extraBytes - Buffer.byteLength(note) * rows.length;
    const body = header + rows.map((row, index) => {
      const padding = index < Math.floor(remainingBytes / 3) ? "ế" : "";
      const tail = index === 0 ? "x".repeat(remainingBytes % 3) : "";
      return row + note + padding + tail;
    }).join("\n");
    expect(Buffer.byteLength(body)).toBe(512 * 1024);
    rpc.mockResolvedValueOnce({ data: { inserted: 2000, skipped: 0, errors: [] } });

    const response = await importCsv(request(`/glossaries/${id}/import`, "POST", body, "text/csv"), route);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 2000, skipped: 0, errors: [] });
    expect(rpc.mock.calls[0]?.[1].p_rows).toHaveLength(2000);
  });

  it("only sends valid CSV lines to the batch RPC and merges per-line errors", async () => {
    const path = `/glossaries/${id}/import`;
    rpc.mockResolvedValueOnce({ data: { inserted: 0, skipped: 0, errors: [{ line: 4, message: "Từ cấm" }] } });
    const response = await importCsv(request(path, "POST", header + "malformed\na,=cmd,,,,\na,b,,,,", "text/csv"), route);
    expect(response.status).toBe(200);
    expect((await response.json()).errors.map(({ line }: { line: number }) => line)).toEqual([2, 3, 4]);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("import_terms", expect.objectContaining({
      p_rows: [expect.objectContaining({ line: 4, sourceTerm: "a", targetTerm: "b" })],
    }));
  });
});
