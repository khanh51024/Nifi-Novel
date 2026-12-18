import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/config/public/route";

const { read, cacheTag } = vi.hoisted(() => ({ read: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/server", async (original) => ({
  ...await original<typeof import("next/server")>(), connection: async () => {},
}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag }));
vi.mock("@/server/db/service-client", () => ({
  getServiceClient: () => ({ schema: (schema: string) => ({
    from: (table: string) => ({
      select: (columns: string) => ({
        in: (column: string, keys: string[]) => read({ schema, table, columns, column, keys }),
      }),
    }),
  }) }),
}));

const request = new NextRequest("https://nifi.example/api/v1/config/public");

beforeEach(() => vi.clearAllMocks());

it("serves only the two public feature flags with a short shared cache", async () => {
  read.mockResolvedValueOnce({ data: [
    { key: "feature.maintenance", value: true },
    { key: "feature.giphy", value: false },
    { key: "unrelated", value: "ignored" },
  ] });
  const response = await GET(request, {});
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=15");
  expect(await response.json()).toEqual({ maintenance: true, giphy: false });
  expect(cacheTag).toHaveBeenCalledWith("config:public");
  expect(read).toHaveBeenCalledExactlyOnceWith({
    schema: "public", table: "app_config", columns: "key,value", column: "key",
    keys: ["feature.maintenance", "feature.giphy"],
  });
});

it("uses the default values when both rows are absent", async () => {
  read.mockResolvedValueOnce({ data: [] });
  expect(await (await GET(request, {})).json()).toEqual({ maintenance: false, giphy: true });
});

it("returns an uncached problem when config cannot be read", async () => {
  read.mockResolvedValueOnce({ error: { code: "42P01" } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await GET(request, {});
  expect(response.status).toBe(500);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ code: "INTERNAL" });
});
