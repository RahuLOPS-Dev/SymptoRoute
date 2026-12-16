import nodemailer from "nodemailer"
import type { Transporter } from "nodemailer"
import { resolveMx } from "dns/promises"
import { db } from "@/lib/db"
import type { OtpPurpose } from "@/lib/otp"

/**
 * OTP email delivery — the code reaches the user ONLY through a real email.
 * It is NEVER disclosed in any API response or UI (the v28 "demo inbox" is
 * gone for good, per the owner's directive).
 *
 * Delivery chain (first layer that succeeds wins; failures fall through):
 *   1. SMTP configured in the ADMIN PANEL (AppConfig "smtp" row, DB) — the
 *      intended way to attach a mail account without a redeploy
 *   2. SMTP from env (SMTP_HOST/PORT/USER/PASS + MAIL_FROM) — ops path
 *   3. Resend HTTP API (RESEND_API_KEY + OTP_FROM_EMAIL)
 *   4. Direct-to-MX best effort (port 25) — works only on networks that
 *      allow outbound SMTP; THIS SANDBOX BLOCKS PORT 25, so locally this
 *      layer always fails and the API answers "couldn't send". Deliverability
 *      without SPF/DKIM is poor anyway; treat it as a last resort.
 *
 * If every layer fails, the caller returns an honest 503 — the login flow
 * degrades to the password tab rather than ever revealing the code.
 */

export type SmtpConfig = {
  host: string
  port: number
  user: string
  pass: string
  from: string
}

export type MailSendResult = {
  ok: boolean
  method: string // which layer succeeded / ran last
  error?: string
}

// ── where the SMTP config comes from ────────────────────────────────────────

async function readSmtpConfig(): Promise<{ cfg: SmtpConfig; source: "admin-smtp" | "env-smtp" } | null> {
  // 1. admin panel (DB row)
  try {
    const row = await db.appConfig.findUnique({ where: { key: "smtp" } })
    if (row) {
      const c = JSON.parse(row.value) as Partial<SmtpConfig>
      if (c?.host && c?.user && c?.pass) {
        return {
          cfg: {
            host: String(c.host),
            port: Number(c.port) || 587,
            user: String(c.user),
            pass: String(c.pass),
            from: String(c.from || c.user),
          },
          source: "admin-smtp",
        }
      }
    }
  } catch {
    // corrupt row — ignore and fall through to env
  }
  // 2. environment
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      cfg: {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
      },
      source: "env-smtp",
    }
  }
  return null
}

/** Public status for the admin settings page (never includes the password). */
export async function getMailStatus(): Promise<{
  adminSmtp: { host: string; port: number; user: string; from: string } | null
  mode: "admin-smtp" | "env-smtp" | "resend" | "direct-mx" | "none"
  from: string | null
}> {
  const got = await readSmtpConfig()
  if (got) {
    return {
      adminSmtp:
        got.source === "admin-smtp"
          ? { host: got.cfg.host, port: got.cfg.port, user: got.cfg.user, from: got.cfg.from }
          : null,
      mode: got.source,
      from: got.cfg.from,
    }
  }
  if (process.env.RESEND_API_KEY && process.env.OTP_FROM_EMAIL) {
    return { adminSmtp: null, mode: "resend", from: process.env.OTP_FROM_EMAIL }
  }
  return { adminSmtp: null, mode: "direct-mx", from: "SymptoRoute <noreply@symptoroute.embarko.app>" }
}

// ── the senders ─────────────────────────────────────────────────────────────

async function sendViaSmtp(
  cfg: SmtpConfig,
  to: string,
  subject: string,
  text: string,
  html: string
): Promise<void> {
  const transport: Transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465, // 465 = implicit TLS; 587 = STARTTLS (nodemailer upgrades automatically)
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  })
  try {
    await transport.sendMail({ from: cfg.from, to, subject, text, html })
  } finally {
    transport.close()
  }
}

async function sendViaResend(
  to: string,
  subject: string,
  text: string,
  html: string
): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: process.env.OTP_FROM_EMAIL, to, subject, text, html }),
  })
  if (!res.ok) throw new Error(`Resend responded ${res.status}`)
}

/**
 * Last resort: look up the recipient's MX and deliver straight to the mail
 * server. No credentials needed — but no SPF/DKIM either (embarko.app has
 * NO SPF record — verified 2026-11-18), so receivers weigh sender
 * reputation: Gmail ACCEPTS these messages at the SMTP level (verified with
 * a 250 to an existing recipient) but then spam-folders or silently drops
 * most of them, while forwarders like DuckDuckGo's @duck.com pass them
 * through. For inbox-reliable delivery attach an SMTP account in Admin →
 * Settings (e.g. a Gmail app password) or RESEND_API_KEY in the env — both
 * take precedence over this layer.
 *
 * VERIFIED WORKING on the Embarko runtime (2026-11-13): the transport
 * connects and Gmail accepts the envelope. This sandbox still BLOCKS
 * outbound port 25, so locally this layer always fails and the API honestly
 * answers "couldn't send". Diagnostic tip: a 550 "no such user" from the
 * receiver means the transport WORKS — the probe address just doesn't exist
 * (use the admin test-send to see the raw error).
 *
 * v64: HELO uses the app's FQDN (bare "symptoroute" looked like a
 * misconfigured client), and a 4xx temporary failure is retried once per MX
 * host after a short pause (greylisting-class deferrals sometimes clear
 * immediately).
 */
async function sendViaDirectMx(
  to: string,
  subject: string,
  text: string,
  html: string
): Promise<void> {
  const domain = to.split("@")[1]?.toLowerCase()
  if (!domain) throw new Error("bad recipient")
  let hosts: string[] = []
  try {
    const mx = await resolveMx(domain)
    hosts = mx.sort((a, b) => a.priority - b.priority).slice(0, 2).map((r) => r.exchange)
  } catch {
    hosts = [] // implicit MX: the domain's A record
  }
  if (hosts.length === 0) hosts = [domain]
  const from = "SymptoRoute <noreply@symptoroute.embarko.app>"

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  /** A 4xx SMTP reply means "come back later" — worth one quick retry. */
  function isTempFailure(e: unknown): boolean {
    const code = (e as { responseCode?: number } | null)?.responseCode
    if (typeof code === "number" && code >= 400 && code <= 499) return true
    return /(^|[^\d])4\d{2}(\s|-)/.test(String((e as { response?: string } | null)?.response ?? ""))
  }

  let lastErr: unknown = null
  for (const host of hosts) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(4000)
      const transport: Transporter = nodemailer.createTransport({
        host,
        port: 25,
        secure: false,
        name: "symptoroute.embarko.app", // FQDN HELO
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 15_000,
        tls: { rejectUnauthorized: false }, // self-signed certs on many MX hosts
      })
      try {
        await transport.sendMail({ from, to, subject, text, html })
        return
      } catch (e) {
        lastErr = e
        // Only a temporary 4xx is worth retrying on this host; permanent
        // failures (5xx, DNS, timeouts) move straight to the next MX.
        if (!isTempFailure(e)) break
      } finally {
        transport.close()
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("direct-MX delivery failed")
}

// ── public API ──────────────────────────────────────────────────────────────

/** Send an arbitrary email through the delivery chain. */
export async function sendMail(
  to: string,
  subject: string,
  text: string,
  html: string
): Promise<MailSendResult> {
  const errors: string[] = []
  const got = await readSmtpConfig()
  if (got) {
    try {
      await sendViaSmtp(got.cfg, to, subject, text, html)
      return { ok: true, method: got.source }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.push(`${got.source}: ${msg}`)
      console.error(`[mailer] ${got.source} failed (${msg}) — falling through`)
    }
  }
  if (process.env.RESEND_API_KEY && process.env.OTP_FROM_EMAIL) {
    try {
      await sendViaResend(to, subject, text, html)
      return { ok: true, method: "resend" }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.push(`resend: ${msg}`)
      console.error(`[mailer] resend failed (${msg}) — falling through`)
    }
  }
  try {
    await sendViaDirectMx(to, subject, text, html)
    return { ok: true, method: "direct-mx" }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    errors.push(`direct-mx: ${msg}`)
  }
  return { ok: false, method: "none", error: errors.join("; ") }
}

/** Send the OTP code email. */
export async function sendOtpEmail(
  to: string,
  code: string,
  purpose: OtpPurpose = "login"
): Promise<MailSendResult> {
  const copy: Record<OtpPurpose, { subject: string; heading: string; line: string }> = {
    login: {
      subject: "Your SymptoRoute login code",
      heading: "Your login code",
      line: "Enter this code to sign in. It expires in 10 minutes.",
    },
    "pw-login": {
      subject: "Your SymptoRoute verification code",
      heading: "Finish signing in",
      line: "Enter this code to complete your password sign-in. It expires in 10 minutes.",
    },
    "pw-register": {
      subject: "Verify your SymptoRoute account",
      heading: "Verify your email",
      line: "Enter this code to finish creating your account. It expires in 10 minutes.",
    },
    "pw-reset": {
      subject: "Reset your SymptoRoute password",
      heading: "Password reset code",
      line: "Enter this code to choose a new password. It expires in 10 minutes.",
    },
    google: {
      subject: "Your SymptoRoute code for Google sign-in",
      heading: "Verify your Google sign-in",
      line: `Enter this code to finish signing in to SymptoRoute with ${to}. It expires in 10 minutes.`,
    },
  }
  const c = copy[purpose]
  const text =
    `Your SymptoRoute verification code is ${code}.\n\n` +
    `${c.line}\n\n` +
    `If you didn't request this, you can ignore this email.`
  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:28px;border:1px solid #e4e4e7;border-radius:12px">
  <p style="margin:0 0 4px;font-size:15px;font-weight:700">SymptoRoute</p>
  <h2 style="margin:0 0 12px;font-size:18px">${c.heading}</h2>
  <p style="margin:0 0 16px;color:#52525b;font-size:14px">${c.line}</p>
  <div style="font-size:32px;font-weight:700;letter-spacing:10px;text-align:center;padding:16px 8px;background:#f4f4f5;border-radius:8px">${code}</div>
  <p style="margin:16px 0 0;color:#a1a1aa;font-size:12px">
    If you didn't request this code, you can safely ignore this email.
  </p>
</div>`
  return sendMail(to, c.subject, text, html)
}
