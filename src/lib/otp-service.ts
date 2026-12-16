import { randomBytes } from "crypto"
import { db } from "@/lib/db"
import {
  generateOtp,
  hashOtp,
  verifyOtp,
  rateLimit,
  refundLastRateHit,
  OTP_TTL_SECONDS,
  OTP_RESEND_COOLDOWN,
  OTP_MAX_ATTEMPTS,
  type OtpPurpose,
} from "@/lib/otp"
import { sendOtpEmail } from "@/lib/mailer"
import { hashSessionToken } from "@/lib/auth"

/** v80: deployment-wide OTP send budget per hour (anti-relay backstop). */
const OTP_GLOBAL_HOURLY = 100

/**
 * Shared issue/verify machinery for EVERY OTP-verified auth path (v54):
 * password login, signup, password reset, Google sign-in and the classic
 * email-code login all route through these two helpers so the guarantees
 * stay identical everywhere:
 *
 *   - codes are 6 CSPRNG digits, stored only as salted scrypt hashes
 *   - delivered by EMAIL only (never in any API response)
 *   - 10-minute lifetime, single use, max 5 wrong attempts
 *   - rate limits: 1 request / 20s per email, 10/h per email, 20/h per IP
 *     (owner directive 2026-11-18: at least 2-3 tries before limiting;
 *     FAILED deliveries are refunded from the per-email bucket so a mail
 *     outage never blocks an honest retry)
 *   - one ACTIVE code per (email, purpose) — a new request replaces it
 *   - a code issued for one purpose can never verify another purpose
 *   - responses stay GENERIC (no attempt counts, no exact waits)
 */

export type IssueResult =
  | { ok: true; message: string }
  | { ok: false; status: number; message: string }

export type ConsumeResult =
  | { ok: true; meta: string; name: string }
  | { ok: false; status: number; message: string }

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email)
}

/** Extract the caller IP — rightmost XFF entry (see src/lib/rate-limit.ts). */
export { clientIp } from "@/lib/rate-limit"

/**
 * Rate-limit + generate + DELIVER + persist a code for (email, purpose).
 * The row is only written AFTER a successful delivery, so no "phantom"
 * codes exist for addresses that were never sent mail.
 */
export async function issueOtp(opts: {
  req: Request
  email: string
  purpose: OtpPurpose
  name?: string
  meta?: unknown
  successMessage: string
}): Promise<IssueResult> {
  const email = opts.email.trim().toLowerCase()
  if (!isValidEmail(email)) {
    return { ok: false, status: 400, message: "Please enter a valid email address." }
  }

  // Rate limits run BEFORE any mail is sent (protects the mail quota).
  const emailKey = `otp:email:${email}`
  const perEmail = rateLimit(emailKey, {
    windowMs: 60 * 60 * 1000,
    max: 10,
    minGapMs: OTP_RESEND_COOLDOWN * 1000,
  })
  if (!perEmail.ok) {
    return {
      ok: false,
      status: 429,
      message: "You're requesting codes too often. Please wait a moment and try again.",
    }
  }
  const perIp = rateLimit(`otp:ip:${clientIp(opts.req)}`, {
    windowMs: 60 * 60 * 1000,
    max: 20,
  })
  if (!perIp.ok) {
    // The per-email hit above is refunded too — the IP block is what's
    // refusing this request, not the address's own budget.
    refundLastRateHit(emailKey)
    return {
      ok: false,
      status: 429,
      message: "Too many code requests from this device. Please try again later.",
    }
  }

  // v80: deployment-wide hourly backstop. Per-IP keys can still be spread
  // by determined senders, but the app as a whole can never relay more than
  // OTP_GLOBAL_HOURLY emails per hour — this is the cap that keeps the
  // product from being usable as a spam relay at all.
  const perApp = rateLimit("otp:global", {
    windowMs: 60 * 60 * 1000,
    max: OTP_GLOBAL_HOURLY,
  })
  if (!perApp.ok) {
    refundLastRateHit(emailKey)
    return {
      ok: false,
      status: 429,
      message: "We're sending a lot of codes right now. Please try again later.",
    }
  }

  const code = generateOtp()

  // Deliver first — on failure no row is created and the client gets an
  // honest "couldn't send". The code is never disclosed either way.
  const sent = await sendOtpEmail(email, code, opts.purpose)
  if (!sent.ok) {
    // A mail that never went out must not burn the address's cooldown or
    // hourly budget (owner directive: 2-3 honest retries stay possible).
    // The per-IP bucket still counts it — that one caps raw request volume.
    refundLastRateHit(emailKey)
    console.error(`[otp] delivery failed for ${email} (${opts.purpose}): ${sent.error}`)
    // A hard "no such user" bounce from the receiving server (Gmail's
    // 550 5.1.1 NoSuchUser etc.) means the ADDRESS is bad, not the mail
    // system — surface a typo hint instead of a misleading "try later".
    if (/(no ?such ?user|550[- ]5\.1\.1)/i.test(sent.error ?? "")) {
      return {
        ok: false,
        status: 400,
        message: "That email address doesn't seem to exist. Please double-check it for typos.",
      }
    }
    return {
      ok: false,
      status: 503,
      message:
        "We couldn't send a verification code right now. Please try again in a few minutes.",
    }
  }

  // Delivered — persist as the single active code for (email, purpose).
  await db.otpCode.deleteMany({
    where: { email, purpose: opts.purpose, consumedAt: null },
  })
  await db.otpCode.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  })
  await db.otpCode.create({
    data: {
      email,
      name: (opts.name ?? "").trim().slice(0, 80),
      purpose: opts.purpose,
      meta: opts.meta === undefined ? "" : JSON.stringify(opts.meta),
      codeHash: hashOtp(code),
      expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
    },
  })

  return { ok: true, message: opts.successMessage }
}

/**
 * Check a submitted code against the active (email, purpose) row and consume
 * it on success. On success the row's pending `meta` payload is returned
 * (and scrubbed from the row) so the caller can finish its flow — signup
 * creates the account from it, reset applies the new password, etc.
 *
 * v80 hardening: pass the request to also enforce per-email/per-IP verify
 * attempt budgets, and the wrong-code increment is an ATOMIC conditional
 * update — concurrent guesses can no longer stretch the 5-attempt budget
 * through a lost-update race.
 */
export async function consumeOtp(
  emailRaw: string,
  code: string,
  purpose: OtpPurpose,
  req?: Request
): Promise<ConsumeResult> {
  const email = emailRaw.trim().toLowerCase()
  if (!email || !/^\d{6}$/.test(code)) {
    return {
      ok: false,
      status: 400,
      message: "Enter the 6-digit code from your email.",
    }
  }

  // v80: verify-endpoint budgets. A code is capped at 5 wrong tries anyway,
  // but the endpoint itself must also be bounded so a 6-digit space can't be
  // brute-forced with fresh codes: 15 verify attempts / 15 min per email and
  // per IP (generous for an honest user who retypes a code).
  const vEmail = rateLimit(`otpverify:email:${email}`, { windowMs: 15 * 60 * 1000, max: 15 })
  if (!vEmail.ok)
    return { ok: false, status: 429, message: "Too many attempts. Please wait a moment and try again." }
  if (req) {
    const vIp = rateLimit(`otpverify:ip:${clientIp(req)}`, { windowMs: 15 * 60 * 1000, max: 30 })
    if (!vIp.ok) {
      refundLastRateHit(`otpverify:email:${email}`)
      return { ok: false, status: 429, message: "Too many attempts from this device. Please try again later." }
    }
  }

  const otp = await db.otpCode.findFirst({
    where: { email, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  })
  if (
    !otp ||
    otp.expiresAt.getTime() < Date.now() ||
    otp.attempts >= OTP_MAX_ATTEMPTS
  ) {
    if (otp) await db.otpCode.deleteMany({ where: { id: otp.id } })
    return {
      ok: false,
      status: 400,
      message: "That code is no longer valid. Please request a new one.",
    }
  }

  if (!verifyOtp(code, otp.codeHash)) {
    // ATOMIC: the increment only lands while the row still has attempts
    // left and is unconsumed — concurrent wrong guesses each cost one real
    // attempt; none can race past the budget.
    const bumped = await db.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    })
    if (bumped.count === 0) {
      await db.otpCode.deleteMany({ where: { id: otp.id } })
      return {
        ok: false,
        status: 429,
        message: "Too many incorrect attempts. Please request a new code.",
      }
    }
    const attemptsNow = otp.attempts + 1
    if (attemptsNow >= OTP_MAX_ATTEMPTS) {
      await db.otpCode.deleteMany({ where: { id: otp.id } })
      return {
        ok: false,
        status: 429,
        message: "Too many incorrect attempts. Please request a new code.",
      }
    }
    return { ok: false, status: 401, message: "Incorrect code. Please try again." }
  }

  // Correct code — consume immediately (single use) and scrub the payload.
  await db.otpCode.update({
    where: { id: otp.id },
    data: { consumedAt: new Date(), meta: "" },
  })
  return { ok: true, meta: otp.meta, name: otp.name }
}

/**
 * Create a fresh 30-day session row for a user and return its token.
 *
 * v80: only a SHA-256 of the token is stored (see hashSessionToken) and
 * expired rows are swept opportunistically so the table never accumulates
 * dead sessions.
 */
export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(24).toString("hex")
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)
  await db.session.create({
    data: { userId, token: hashSessionToken(token), expiresAt },
  })
  try {
    await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } })
  } catch {
    // sweep is best-effort; expiry is enforced on every read anyway
  }
  return token
}
