import { describe, expect, it } from "vitest"

import { applyMyRating } from "@/features/ratings/rating-summary"

const rated = (score: number, moderationStatus: "approved" | "pending" = "approved") => ({
  score,
  moderationStatus,
})

describe("applyMyRating", () => {
  it("adds, edits and removes the user's own rating", () => {
    const created = applyMyRating({ avg: null, count: 0 }, null, rated(5))
    expect(created).toEqual({ avg: 5, count: 1 })
    const edited = applyMyRating(created, rated(5), rated(4))
    expect(edited).toEqual({ avg: 4, count: 1 })
    expect(applyMyRating(edited, rated(4), null)).toEqual({ avg: null, count: 0 })
  })

  it("keeps other people's ratings in the average", () => {
    expect(applyMyRating({ avg: 4, count: 3 }, null, rated(2))).toEqual({ avg: 3.5, count: 4 })
  })

  it("ignores ratings that are not approved, like the database does", () => {
    expect(applyMyRating({ avg: 4, count: 2 }, null, rated(1, "pending"))).toEqual({ avg: 4, count: 2 })
    expect(applyMyRating({ avg: 4, count: 2 }, rated(4), rated(4, "pending"))).toEqual({ avg: 4, count: 1 })
    expect(applyMyRating({ avg: 4, count: 2 }, rated(1, "pending"), null)).toEqual({ avg: 4, count: 2 })
  })

  it("stays within the 1-5 scale despite the rounded server average", () => {
    expect(applyMyRating({ avg: 1.33, count: 3 }, rated(2), null).avg).toBe(1)
  })
})
