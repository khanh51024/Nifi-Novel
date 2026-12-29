import { afterEach, describe, expect, it, vi } from "vitest"

import {
  PRIVATE_VARIANT_STORAGE_KEY,
  clearPrivateVariantPreference,
  readPrivateVariantNovels,
  rememberPrivateVariant,
} from "@/features/reader/private-variant-preference"
import { applyTermDecision } from "@/features/studio/glossary/term-cache"
import type { GlossaryTerm } from "@/lib/contracts/glossary"

function fakeStorage(): Map<string, string> {
  const data = new Map<string, string>()
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  })
  return data
}

afterEach(() => vi.unstubAllGlobals())

describe("private variant preference", () => {
  it("remembers, forgets and clears the choice", () => {
    const data = fakeStorage()
    rememberPrivateVariant("u1", "n1", true)
    rememberPrivateVariant("u1", "n2", true)
    rememberPrivateVariant("u1", "n1", true)
    expect(readPrivateVariantNovels("u1")).toEqual(["n1", "n2"])
    rememberPrivateVariant("u1", "n1", false)
    expect(readPrivateVariantNovels("u1")).toEqual(["n2"])
    clearPrivateVariantPreference()
    expect(data.size).toBe(0)
  })

  it("never applies one account's choice to another", () => {
    fakeStorage()
    rememberPrivateVariant("u1", "n1", true)
    expect(readPrivateVariantNovels("u2")).toEqual([])
    rememberPrivateVariant("u2", "n2", true)
    expect(readPrivateVariantNovels("u1")).toEqual([])
  })

  it("caps the list and ignores broken or blocked storage", () => {
    const data = fakeStorage()
    for (let i = 0; i < 130; i += 1) rememberPrivateVariant("u1", `n${i}`, true)
    expect(readPrivateVariantNovels("u1")).toHaveLength(100)
    expect(readPrivateVariantNovels("u1")[0]).toBe("n129")
    for (const broken of ["{", "null", "[]", '{"user":"u1","novels":"x"}']) {
      data.set(PRIVATE_VARIANT_STORAGE_KEY, broken)
      expect(readPrivateVariantNovels("u1")).toEqual([])
    }
    vi.stubGlobal("window", undefined)
    expect(() => rememberPrivateVariant("u1", "n1", true)).not.toThrow()
    expect(readPrivateVariantNovels("u1")).toEqual([])
  })
})

describe("applyTermDecision", () => {
  const term = (
    id: string,
    sourceTerm: string,
    status: GlossaryTerm["status"]
  ): GlossaryTerm => ({
    id,
    glossaryId: "g",
    sourceTerm,
    targetTerm: "x",
    termType: "other",
    aliases: [],
    status,
    replacesTermId: null,
    proposedBy: null,
    note: null,
    priority: 50,
    createdAt: "2026-12-29T00:00:00Z",
    decidedAt: null,
  })
  const terms = [
    term("old", "Keeper", "approved"),
    term("same", "Lamp", "approved"),
    term("other", "River", "approved"),
    term("new", "lamp", "proposed"),
    term("rejected", "lamp", "rejected"),
  ]
  const statuses = (list: GlossaryTerm[]) =>
    Object.fromEntries(list.map((item) => [item.id, item.status]))

  it("supersedes the replaced term and approved terms with the same source", () => {
    expect(
      statuses(
        applyTermDecision(terms, {
          id: "new",
          sourceTerm: "lamp",
          replacesTermId: "old",
          status: "approved",
        })
      )
    ).toEqual({
      old: "superseded",
      same: "superseded",
      other: "approved",
      new: "approved",
      rejected: "rejected",
    })
  })

  it("only marks the proposal when it is rejected", () => {
    expect(
      statuses(
        applyTermDecision(terms, {
          id: "new",
          sourceTerm: "lamp",
          replacesTermId: "old",
          status: "rejected",
        })
      )
    ).toEqual({ ...statuses(terms), new: "rejected" })
  })
})
