import { type APIRequestContext, expect, type Page, request } from "@playwright/test"

import {
  READING_FLOW_ACCOUNTS,
  type ReadingFlowProjectName,
  SEED_LOCAL_PASSWORD,
} from "../fixtures/seed-accounts"

export function pickReadingFlowAccount(projectName: string): {
  email: string
  password: string
} {
  if (projectName in READING_FLOW_ACCOUNTS) {
    return {
      email: READING_FLOW_ACCOUNTS[projectName as ReadingFlowProjectName],
      password: SEED_LOCAL_PASSWORD,
    }
  }
  throw new Error(
    `Unsupported Playwright project for reading-flow: ${projectName}`
  )
}

export function visibleReader(page: Page) {
  return page.locator('[data-reader-root="true"]:visible')
}

export async function waitForHydratedReader(page: Page) {
  const reader = page.locator(
    '[data-reader-root="true"][data-hydrated="true"]:visible'
  )
  await expect(reader).toBeVisible()
  return reader
}

export function resolveBaseOrigin(baseURL: string | undefined): {
  baseURL: string
  origin: string
} {
  if (!baseURL) {
    throw new Error("Playwright project must configure use.baseURL")
  }
  const url = new URL(baseURL)
  return {
    baseURL: url.toString().replace(/\/$/, ""),
    origin: url.origin,
  }
}

async function deleteBookmark(
  api: APIRequestContext,
  origin: string,
  bookmarkId: string
): Promise<void> {
  await api.delete(`/api/v1/me/bookmarks/${encodeURIComponent(bookmarkId)}`, {
    headers: { Origin: origin },
  })
}

export async function cleanupMemberReadingData(options: {
  baseURL: string | undefined
  email: string
  password: string
  novelId: string
  bookmarkIds?: readonly string[]
}): Promise<void> {
  const { baseURL, origin } = resolveBaseOrigin(options.baseURL)
  const api = await request.newContext({ baseURL })

  try {
    const signInRes = await api.post("/api/v1/auth/sign-in", {
      headers: { Origin: origin },
      data: {
        email: options.email,
        password: options.password,
      },
    })
    if (!signInRes.ok()) {
      return
    }

    const idsToDelete = new Set(options.bookmarkIds ?? [])
    const listRes = await api.get(
      `/api/v1/me/bookmarks?novelId=${encodeURIComponent(options.novelId)}`
    )
    if (listRes.ok()) {
      const bookmarks = (await listRes.json()) as Array<{ id?: string }>
      for (const item of bookmarks) {
        if (item.id) {
          idsToDelete.add(item.id)
        }
      }
    }

    for (const id of idsToDelete) {
      await deleteBookmark(api, origin, id)
    }

    await api.delete(
      `/api/v1/me/favorites/${encodeURIComponent(options.novelId)}`,
      { headers: { Origin: origin } }
    )

    await api.delete(
      `/api/v1/me/history/${encodeURIComponent(options.novelId)}`,
      { headers: { Origin: origin } }
    )

    await api.post("/api/v1/auth/sign-out", {
      headers: { Origin: origin },
    })
  } finally {
    await api.dispose()
  }
}
