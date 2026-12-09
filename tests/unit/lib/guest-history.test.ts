import { afterEach, describe, expect, it, vi } from "vitest";
import { GUEST_HISTORY_KEY, guestHistory, type GuestHistoryItem } from "@/lib/history/guest-history";
import { historySyncInputSchema } from "@/lib/schemas/library";

function fakeStorage(): Map<string, string> {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  return data;
}

function entry(index: number, clientTs = new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString()): GuestHistoryItem {
  const novelId = `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  return {
    novelId,
    chapterId: "20000000-0000-4001-8000-000000000001",
    paragraphIndex: 1,
    percent: 0.3,
    clientTs,
    novel: { id: novelId, slug: `truyen-${index}`, title: "Truyện mẫu", coverUrl: null },
    chapter: { number: 1, title: "Chương mẫu" },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("guestHistory", () => {
  it("can be called during SSR", () => {
    vi.stubGlobal("window", undefined);
    guestHistory.write(entry(0));
    guestHistory.clear();
    expect(guestHistory.read()).toEqual([]);
    expect(guestHistory.toSyncPayload()).toEqual({ items: [] });
  });

  it("ignores corrupt JSON and recovers valid entries mixed with invalid data", () => {
    const storage = fakeStorage();
    storage.set(GUEST_HISTORY_KEY, "{");
    expect(guestHistory.read()).toEqual([]);
    guestHistory.write(entry(0));
    expect(guestHistory.read()).toEqual([entry(0)]);
    storage.set(GUEST_HISTORY_KEY, JSON.stringify([{}, entry(1), { ...entry(2), percent: 2 }]));
    expect(guestHistory.read()).toEqual([entry(1)]);
  });

  it("handles denied storage access and failed mutations", () => {
    const unavailable = () => { throw new Error("Storage unavailable"); };
    vi.stubGlobal("window", { get localStorage() { return unavailable(); } });
    expect(guestHistory.read()).toEqual([]);
    expect(() => guestHistory.write(entry(0))).not.toThrow();
    expect(() => guestHistory.clear()).not.toThrow();

    vi.stubGlobal("window", {
      localStorage: { getItem: () => null, setItem: unavailable, removeItem: unavailable },
    });
    expect(() => guestHistory.write(entry(0))).not.toThrow();
    expect(() => guestHistory.clear()).not.toThrow();
  });

  it("keeps the newest timestamp per novel, comparing actual instants", () => {
    fakeStorage();
    const original = entry(0, "2026-12-01T00:30:00Z");
    const older = { ...entry(0, "2026-12-01T07:00:00+07:00"), percent: 0.1 };
    const newer = { ...entry(0, "2026-12-01T01:45:00+01:00"), percent: 0.8 };
    guestHistory.write(original);
    guestHistory.write(older);
    expect(guestHistory.read()).toEqual([original]);
    guestHistory.write(newer);
    expect(guestHistory.read()).toEqual([newer]);
    const latest = { ...newer, clientTs: "2026-12-01T00:45:00.000001Z" };
    guestHistory.write(latest);
    expect(guestHistory.read()).toEqual([latest]);
  });

  it("persists only the 100 newest distinct novels and syncs progress fields only", () => {
    const storage = fakeStorage();
    for (let index = 0; index < 105; index++) guestHistory.write(entry(index));
    const read = guestHistory.read();
    expect(JSON.parse(storage.get(GUEST_HISTORY_KEY) ?? "[]")).toHaveLength(100);
    expect(read).toHaveLength(100);
    expect(read[0]).toEqual(entry(104));
    expect(read.at(-1)).toEqual(entry(5));
    const payload = historySyncInputSchema.parse(guestHistory.toSyncPayload());
    expect(payload.items).toHaveLength(100);
    const { novelId, chapterId, percent, paragraphIndex, clientTs } = entry(104);
    expect(payload.items[0]).toEqual({ novelId, chapterId, percent, paragraphIndex, clientTs });
    guestHistory.clear(novelId);
    expect(guestHistory.read()).toHaveLength(99);
    guestHistory.clear();
    expect(storage.has(GUEST_HISTORY_KEY)).toBe(false);
  });
});
