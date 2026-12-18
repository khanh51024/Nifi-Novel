import { createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { expect, type Browser, type Cookie, type Page } from "@playwright/test"

import type {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaStatusResponse,
} from "../../../src/lib/contracts/account"
import { SEED_LOCAL_PASSWORD } from "./seed-accounts"

const AUTH_STATE_DIR = path.resolve(process.cwd(), ".playwright-auth")
const LOCK_TIMEOUT_MS = 60_000
const LOCK_POLL_MS = 150
const STALE_LOCK_MS = 90_000
const TOTP_STEP_MS = 30_000
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

interface StoredFactorSecret {
  factorId: string
  secret: string
  lastCounter?: number
  cookies?: Cookie[]
  cookiesSavedAt?: number
}

const CACHED_COOKIES_MAX_AGE_MS = 10 * 60 * 1000

export type StaffCookiesResult =
  | { ok: true; cookies: Cookie[] }
  | { ok: false; reason: string }

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, "")
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

export function generateTotp(
  secret: string,
  timeMs: number = Date.now()
): string {
  const key = decodeBase32(secret)
  const counter = BigInt(Math.floor(timeMs / TOTP_STEP_MS))
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(counter, 0)
  const digest = createHmac("sha1", key).update(counterBuf).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(binary % 1_000_000).padStart(6, "0")
}

export function resolveBaseOrigin(baseURL: string | undefined): string {
  return new URL(baseURL ?? "http://localhost:3000").origin
}

export async function signInLocal(
  page: Page,
  baseURL: string | undefined,
  email: string,
  options?: { allowSignUp?: boolean }
) {
  const origin = resolveBaseOrigin(baseURL)
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(origin).hostname
  )
  const headers = { Origin: origin }
  const data = { email, password: SEED_LOCAL_PASSWORD }

  let res = await page.request.post("/api/v1/auth/sign-in", { headers, data })
  if (res.status() === 401 && options?.allowSignUp) {
    const signUp = await page.request.post("/api/v1/auth/sign-up", {
      headers,
      data,
    })
    if (!signUp.ok()) {
      return { ok: false, origin }
    }
    res = await page.request.post("/api/v1/auth/sign-in", { headers, data })
  }
  return { ok: res.ok(), origin }
}

/**
 * Enrolls & verifies a fresh TOTP factor on a disposable test account.
 * For shared seed staff accounts, always use `getStaffCookies` instead.
 */
export async function elevateSessionToAal2(
  page: Page,
  origin: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const headers = { Origin: origin }
  const statusRes = await page.request.get("/api/v1/auth/mfa")
  if (!statusRes.ok()) {
    return {
      ok: false,
      reason: `Không lấy được trạng thái MFA (${statusRes.status()}).`,
    }
  }
  const mfaStatus = (await statusRes.json()) as MfaStatusResponse
  if (mfaStatus.aal === "aal2") {
    return { ok: true }
  }
  if (mfaStatus.factors.some((factor) => factor.status === "verified")) {
    return {
      ok: false,
      reason:
        "Tài khoản đã có factor MFA đã xác minh từ trước — chạy pnpm db:reset.",
    }
  }

  const enrollRes = await page.request.post("/api/v1/auth/mfa/enroll", {
    headers,
    data: {},
  })
  if (!enrollRes.ok()) {
    return {
      ok: false,
      reason: `Không thể tạo factor TOTP (${enrollRes.status()}).`,
    }
  }
  const enrolled = (await enrollRes.json()) as MfaEnrollResponse

  const verified = await challengeAndVerifyTotp(
    page,
    headers,
    enrolled.factorId,
    enrolled.secret
  )
  if (!verified.ok) {
    return { ok: false, reason: verified.reason }
  }
  return { ok: true }
}

async function challengeAndVerifyTotp(
  page: Page,
  headers: Record<string, string>,
  factorId: string,
  secret: string,
  previousCounter?: number
): Promise<{ ok: true; counter: number } | { ok: false; reason: string }> {
  const attemptVerify = async () => {
    const challengeRes = await page.request.post("/api/v1/auth/mfa/challenge", {
      headers,
      data: { factorId },
    })
    if (!challengeRes.ok()) {
      return {
        ok: false as const,
        status: challengeRes.status(),
        reason: `Không thể tạo challenge MFA (${challengeRes.status()}).`,
      }
    }
    const challenge = (await challengeRes.json()) as MfaChallengeResponse
    const nowMs = Date.now()
    const counter = Math.floor(nowMs / TOTP_STEP_MS)
    const code = generateTotp(secret, nowMs)
    const verifyRes = await page.request.post("/api/v1/auth/mfa/verify", {
      headers,
      data: {
        factorId,
        challengeId: challenge.challengeId,
        code,
      },
    })
    if (!verifyRes.ok()) {
      return {
        ok: false as const,
        status: verifyRes.status(),
        counter,
        reason: `Xác minh TOTP thất bại (${verifyRes.status()}).`,
      }
    }
    return { ok: true as const, counter }
  }

  const first = await attemptVerify()
  if (first.ok) {
    return { ok: true, counter: first.counter }
  }

  // If Supabase rejects a code already used in this 30s TOTP window (or right on a boundary),
  // wait for the next 30s step and retry once.
  const currentCounter = Math.floor(Date.now() / TOTP_STEP_MS)
  const mayBeReplayOrBoundary =
    first.status === 400 ||
    first.status === 422 ||
    (previousCounter !== undefined && currentCounter <= previousCounter)

  if (mayBeReplayOrBoundary) {
    const nextStepMs = (currentCounter + 1) * TOTP_STEP_MS
    const waitMs = Math.max(250, Math.min(TOTP_STEP_MS + 500, nextStepMs - Date.now() + 250))
    await sleep(waitMs)
    const second = await attemptVerify()
    if (second.ok) {
      return { ok: true, counter: second.counter }
    }
    return { ok: false, reason: second.reason }
  }

  return { ok: false, reason: first.reason }
}

function safeFileKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9._@-]/g, "_")
}

function readStoredSecret(secretPath: string): StoredFactorSecret | null {
  try {
    if (!fs.existsSync(secretPath)) return null
    const raw = fs.readFileSync(secretPath, "utf8")
    const parsed = JSON.parse(raw) as Partial<StoredFactorSecret>
    if (
      typeof parsed.factorId === "string" &&
      parsed.factorId.length > 0 &&
      typeof parsed.secret === "string" &&
      parsed.secret.length > 0
    ) {
      return {
        factorId: parsed.factorId,
        secret: parsed.secret,
        lastCounter:
          typeof parsed.lastCounter === "number"
            ? parsed.lastCounter
            : undefined,
        cookies: Array.isArray(parsed.cookies) ? parsed.cookies : undefined,
        cookiesSavedAt:
          typeof parsed.cookiesSavedAt === "number"
            ? parsed.cookiesSavedAt
            : undefined,
      }
    }
    return null
  } catch {
    return null
  }
}

function writeStoredSecret(
  secretPath: string,
  payload: StoredFactorSecret
): void {
  fs.mkdirSync(path.dirname(secretPath), { recursive: true })
  const tmpPath = `${secretPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8")
  fs.renameSync(tmpPath, secretPath)
}

async function acquireEmailLock(lockPath: string): Promise<() => void> {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true })
  const deadline = Date.now() + LOCK_TIMEOUT_MS

  while (true) {
    try {
      const fd = fs.openSync(lockPath, "wx")
      try {
        fs.writeFileSync(
          fd,
          JSON.stringify({ pid: process.pid, createdAt: Date.now() })
        )
      } finally {
        fs.closeSync(fd)
      }
      return () => {
        try {
          fs.unlinkSync(lockPath)
        } catch {
          // Lock already removed.
        }
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code !== "EEXIST") {
        throw error
      }

      // Clean up stale lock left behind by an abruptly killed process.
      try {
        const stat = fs.statSync(lockPath)
        if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
          fs.unlinkSync(lockPath)
          continue
        }
      } catch {
        // Lock was released concurrently; retry immediately.
        continue
      }

      if (Date.now() >= deadline) {
        throw new Error(
          `Quá thời gian chờ khóa xác thực MFA (${lockPath}) sau 60 giây.`
        )
      }
      await sleep(LOCK_POLL_MS)
    }
  }
}

/**
 * Signs in a shared local staff account (`seed-moderator@example.test`,
 * `seed-admin@example.test`, etc.), elevates the session to aal2 safely across
 * concurrent Playwright workers and repeated runs, and returns session cookies.
 *
 * Persists `{ factorId, secret }` in `.playwright-auth/<email>.json` (gitignored)
 * and serializes enrollment/verification per email with `.playwright-auth/<email>.lock`.
 */
export async function getStaffCookies(
  browser: Browser,
  baseURL: string | undefined,
  email: string
): Promise<StaffCookiesResult> {
  const key = safeFileKey(email)
  const lockPath = path.join(AUTH_STATE_DIR, `${key}.lock`)
  const secretPath = path.join(AUTH_STATE_DIR, `${key}.json`)

  let releaseLock: (() => void) | null = null
  try {
    releaseLock = await acquireEmailLock(lockPath)

    const context = await browser.newContext({
      baseURL,
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
    })
    try {
      const page = await context.newPage()
      const stored = readStoredSecret(secretPath)

      // Fast path: reuse recent aal2 cookies if still valid on the local server
      // (avoids hitting TOTP 30s replay limits across parallel Playwright workers).
      if (
        stored?.cookies &&
        stored.cookies.length > 0 &&
        stored.cookiesSavedAt !== undefined &&
        Date.now() - stored.cookiesSavedAt < CACHED_COOKIES_MAX_AGE_MS
      ) {
        await context.addCookies(stored.cookies)
        const cachedStatusRes = await page.request.get("/api/v1/auth/mfa")
        if (cachedStatusRes.ok()) {
          const cachedMfa = (await cachedStatusRes.json()) as MfaStatusResponse
          if (cachedMfa.aal === "aal2") {
            return { ok: true, cookies: await context.cookies() }
          }
        }
        await context.clearCookies()
      }

      const signedIn = await signInLocal(page, baseURL, email)
      if (!signedIn.ok) {
        return {
          ok: false,
          reason: `Không đăng nhập được ${email} trên Supabase local.`,
        }
      }

      const headers = { Origin: signedIn.origin }
      const statusRes = await page.request.get("/api/v1/auth/mfa")
      if (!statusRes.ok()) {
        return {
          ok: false,
          reason: `Không lấy được trạng thái MFA (${statusRes.status()}).`,
        }
      }
      const mfaStatus = (await statusRes.json()) as MfaStatusResponse
      if (mfaStatus.aal === "aal2") {
        return { ok: true, cookies: await context.cookies() }
      }

      const verifiedFactors = mfaStatus.factors.filter(
        (factor) => factor.status === "verified"
      )

      if (verifiedFactors.length > 0) {
        const matched = stored
          ? verifiedFactors.find((factor) => factor.id === stored.factorId)
          : undefined

        if (!matched || !stored) {
          return {
            ok: false,
            reason: `Tài khoản ${email} đã có factor MFA đã xác minh nhưng không có secret trong .playwright-auth — chạy pnpm db:reset.`,
          }
        }

        const verified = await challengeAndVerifyTotp(
          page,
          headers,
          matched.id,
          stored.secret,
          stored.lastCounter
        )
        if (!verified.ok) {
          return { ok: false, reason: verified.reason }
        }

        const cookies = await context.cookies()
        writeStoredSecret(secretPath, {
          factorId: matched.id,
          secret: stored.secret,
          lastCounter: verified.counter,
          cookies,
          cookiesSavedAt: Date.now(),
        })
        return { ok: true, cookies }
      }

      // No verified factor yet: enroll a new factor, persist its secret, then verify.
      const enrollRes = await page.request.post("/api/v1/auth/mfa/enroll", {
        headers,
        data: {},
      })
      if (!enrollRes.ok()) {
        return {
          ok: false,
          reason: `Không thể tạo factor TOTP (${enrollRes.status()}).`,
        }
      }
      const enrolled = (await enrollRes.json()) as MfaEnrollResponse

      writeStoredSecret(secretPath, {
        factorId: enrolled.factorId,
        secret: enrolled.secret,
      })

      const verified = await challengeAndVerifyTotp(
        page,
        headers,
        enrolled.factorId,
        enrolled.secret
      )
      if (!verified.ok) {
        return { ok: false, reason: verified.reason }
      }

      const cookies = await context.cookies()
      writeStoredSecret(secretPath, {
        factorId: enrolled.factorId,
        secret: enrolled.secret,
        lastCounter: verified.counter,
        cookies,
        cookiesSavedAt: Date.now(),
      })
      return { ok: true, cookies }
    } finally {
      await context.close()
    }
  } finally {
    releaseLock?.()
  }
}
