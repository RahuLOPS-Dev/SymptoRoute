import { randomBytes, randomInt, scryptSync, timingSafeEqual } from "crypto"

/**
 * Passwordless OTP login — core primitives.
 *
 * Security properties (each maps to a line below):
 *  - codes are 6 digits from crypto.randomInt (uniform, CSPRNG)
 *  - codes are stored ONLY as salted scrypt hashes, compared timing-safe
 *  - 10-minute lifetime, single use, max 5 wrong attempts
 *  - rate limits: 1 request / 20s per email, 10/h per email, 20/h per IP
 *    (owner directive 2026-11-18: users get at least 2-3 tries before any
 *    limit bites; FAILED deliveries are refunded so a mail outage never
 *    burns the per-email cooldown or hourly budget)
 *
 * Delivery (src/lib/mailer.ts): the code reaches the user ONLY via a real
 * email (admin-panel SMTP > env SMTP > Resend > direct-MX). It is never
 * disclosed in any API response or the UI. API responses are also
 * deliberately GENERIC about the mechanics (no attempt counts, no exact
 * wait times) — users and attackers don't get a map of the defenses.
 */

export const OTP_LENGTH = 6
export const OTP_TTL_SECONDS = 10 * 60 // code lifetime: 10 minutes
export const OTP_RESEND_COOLDOWN = 20 // seconds between code requests (owner: allow 2-3 quick retries)
export const OTP_MAX_ATTEMPTS = 5 // wrong entries before the code dies

/**
 * Which auth flow a code belongs to. A code issued for one purpose can never
 * verify another (the verify step filters by purpose) — see schema comment.
 */
export type OtpPurpose = "login" | "pw-login" | "pw-register" | "pw-reset" | "google"

// ---------- code generation & hashing ----------

export function generateOtp(): string {
  // randomInt is crypto-grade and uniform over [0, 1e6) — no modulo bias.
  return String(randomInt(0, 1_000_000)).padStart(OTP_LENGTH, "0")
}

export function hashOtp(code: string): string {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(code, salt, 32).toString("hex")
  return `${salt}:${hash}`
}

export function verifyOtp(code: string, stored: string): boolean {
  const [salt, hash] = stored.split(":")
  if (!salt || !hash) return false
  const storedBuf = Buffer.from(hash, "hex")
  const testBuf = scryptSync(code, salt, 32)
  return storedBuf.length === testBuf.length && timingSafeEqual(storedBuf, testBuf)
}

// ---------- in-memory rate limiting (single-instance app) ----------

type RateOptions = { windowMs: number; max: number; minGapMs?: number }
type RateVerdict = { ok: boolean; retryAfterMs: number }

const buckets = new Map<string, number[]>()

/**
 * Sliding-window limiter over request timestamps. Returns ok=false when the
 * key is over budget (the wait time stays INTERNAL — client messages never
 * reveal the limits). State is process-local — a restart clears it, which
 * is acceptable (limits are anti-abuse, not auth).
 */
export function rateLimit(key: string, opts: RateOptions): RateVerdict {
  const now = Date.now()
  const window = (buckets.get(key) ?? []).filter((t) => now - t < opts.windowMs)
  const last = window[window.length - 1]
  if (last !== undefined && opts.minGapMs && now - last < opts.minGapMs) {
    return { ok: false, retryAfterMs: opts.minGapMs - (now - last) }
  }
  if (window.length >= opts.max) {
    return { ok: false, retryAfterMs: opts.windowMs - (now - window[0]) }
  }
  window.push(now)
  buckets.set(key, window)
  // opportunistic cleanup so the map cannot grow unbounded
  if (buckets.size > 5000) {
    for (const [k, ts] of buckets) {
      if (ts.every((t) => now - t >= 60 * 60 * 1000)) buckets.delete(k)
    }
  }
  return { ok: true, retryAfterMs: 0 }
}

/**
 * Undo the most recent accepted hit for a key. Used when a rate-limited
 * action FAILED downstream (e.g. the OTP email could not be delivered):
 * a mail that never went out must not burn the caller's cooldown or hourly
 * mail budget, so an immediate honest retry stays possible. The per-IP
 * bucket is deliberately NOT refunded — it caps raw request volume
 * regardless of outcome.
 */
export function refundLastRateHit(key: string): void {
  const window = buckets.get(key)
  if (window && window.length > 0) window.pop()
}
