import { describe, expect, it } from "vitest"

import {
  PLACEHOLDER_SLUG,
  withStaticParamsFallback,
} from "@/lib/utils/static-params"

describe("withStaticParamsFallback", () => {
  it("giữ nguyên danh sách khi có dữ liệu", () => {
    const params = [{ slug: "truyen-a" }]
    expect(withStaticParamsFallback(params, { slug: PLACEHOLDER_SLUG })).toBe(params)
  })

  it("trả tham số giữ chỗ khi rỗng, slug không trùng được slug thật", () => {
    expect(withStaticParamsFallback([], { slug: PLACEHOLDER_SLUG })).toEqual([
      { slug: PLACEHOLDER_SLUG },
    ])
    // Cùng quy tắc với novels_slug_check / genres_slug_check.
    expect(PLACEHOLDER_SLUG).not.toMatch(/^[a-z0-9-]{1,120}$/)
  })
})
