/**
 * mail-catcher — dev-only ESMTP sink + HTTP inspection API in ONE Bun process.
 *
 *   SMTP :3025  minimal plain-ESMTP server (node:net). Works with nodemailer
 *               transports configured as { host: "127.0.0.1", port: 3025,
 *               secure: false, auth: {...} }. AUTH PLAIN / LOGIN accepted with
 *               ANY credentials; no STARTTLS (never advertised).
 *   HTTP :3026  Bun.serve inspection API (CORS: *) so tests / curl can read
 *               the captured mail without a real mailbox.
 *
 * This is a TESTING TOOL for verifying OTP email flows inside the sandbox
 * (outbound port 25 is blocked here, so real SMTP can never leave). It is NOT
 * part of the production deploy and is never linked from the product UI —
 * the product itself never exposes OTP codes; only this catcher reveals them,
 * for QA. Storage is purely in-memory.
 */
import net from "node:net"

process.on("uncaughtException", (e) => console.error("[mail-catcher] uncaughtException:", e))
process.on("unhandledRejection", (e) => console.error("[mail-catcher] unhandledRejection:", e))

// ── in-memory storage ───────────────────────────────────────────────────────

type StoredEmail = {
  to: string
  subject: string | null
  from: string | null
  code: string | null
  textPreview: string
  receivedAt: string // ISO string
}

const MAX_PER_ADDRESS = 50
/** key: lowercased envelope RCPT address -> array of captured emails (oldest first) */
const mailboxes = new Map<string, StoredEmail[]>()
/** lifetime counter of captured messages (reset only by a full DELETE /clear) */
let totalCaptured = 0

function store(recipients: string[], email: StoredEmail): void {
  for (const rcpt of recipients) {
    const list = mailboxes.get(rcpt) ?? []
    list.push(email)
    while (list.length > MAX_PER_ADDRESS) list.shift() // cap: drop oldest
    mailboxes.set(rcpt, list)
  }
  totalCaptured++
}

// ── RFC 2047 encoded-word decoding (best effort) ────────────────────────────

function decodeQEncoded(data: string): string {
  const bytes: number[] = []
  for (let i = 0; i < data.length; i++) {
    const ch = data[i]
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(data.slice(i + 1, i + 3))) {
      bytes.push(parseInt(data.slice(i + 1, i + 3), 16))
      i += 2
    } else if (ch === "_") {
      bytes.push(0x20)
    } else {
      bytes.push(data.charCodeAt(i))
    }
  }
  return Buffer.from(bytes).toString("utf-8")
}

function decodeMimeHeader(value: string): string {
  return value.replace(/=\?([^?]*)\?([bBqQ])\?([^?]*)\?=/g, (whole, _charset, enc, payload) => {
    try {
      return enc.toLowerCase() === "b"
        ? Buffer.from(payload, "base64").toString("utf-8")
        : decodeQEncoded(payload)
    } catch {
      return whole // best effort — keep the raw encoded word
    }
  })
}

// ── email parsing ───────────────────────────────────────────────────────────

function splitHeaderBody(text: string): { headerBlock: string; body: string } {
  const crlf = text.indexOf("\r\n\r\n")
  const lf = text.indexOf("\n\n")
  if (crlf !== -1 && (lf === -1 || crlf <= lf)) {
    return { headerBlock: text.slice(0, crlf), body: text.slice(crlf + 4) }
  }
  if (lf !== -1) {
    return { headerBlock: text.slice(0, lf), body: text.slice(lf + 2) }
  }
  return { headerBlock: text, body: "" }
}

function getHeader(headerBlock: string, name: string): string | null {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ") // RFC 5322 folding
  for (const line of unfolded.split(/\r?\n/)) {
    const m = line.match(/^[ \t]*([A-Za-z0-9-]+)[ \t]*:(.*)$/)
    if (m && m[1].toLowerCase() === name) return m[2].trim()
  }
  return null
}

function extractAddress(raw: string): string {
  const angle = raw.match(/<([^>]*)>/)
  if (angle) return angle[1].trim().toLowerCase()
  return (raw.trim().split(/\s+/)[0] || "").toLowerCase()
}

/** First standalone 6-digit number in the BODY; whole raw email as fallback. */
function extractCode(body: string, raw: string): string | null {
  const m = body.match(/\b\d{6}\b/)
  if (m) return m[0]
  const fallback = raw.match(/\b\d{6}\b/)
  return fallback ? fallback[0] : null
}

function parseAndStore(rawMessage: string, envelopeFrom: string, envelopeRcpts: string[]): void {
  const { headerBlock, body } = splitHeaderBody(rawMessage)
  const subjectRaw = getHeader(headerBlock, "subject")
  const subject = subjectRaw === null ? null : decodeMimeHeader(subjectRaw)
  const headerTo = getHeader(headerBlock, "to")
  const headerFrom = getHeader(headerBlock, "from")
  const code = extractCode(body, rawMessage)
  const textPreview = body.replace(/\s+/g, " ").trim().slice(0, 300)

  let recipients = envelopeRcpts.filter(Boolean)
  if (recipients.length === 0 && headerTo) {
    recipients = headerTo.split(",").map(extractAddress).filter(Boolean)
  }
  if (recipients.length === 0) recipients = ["(no-recipient)"]

  store(recipients, {
    to: headerTo ?? recipients.join(", "),
    subject,
    from: headerFrom ?? (envelopeFrom || null),
    code,
    textPreview,
    receivedAt: new Date().toISOString(),
  })

  console.log(
    `[smtp] captured mail -> ${recipients.join(", ")} | code=${code ?? "-"} | subject=${subject ?? "-"}`
  )
}

// ── ESMTP server on :3025 (node:net) ───────────────────────────────────────

const SMTP_PORT = 3025
const TERMINATOR = Buffer.from("\r\n.\r\n") // end-of-DATA marker
const EMPTY = Buffer.alloc(0)
const MAX_CMD_LINE = 64 * 1024
const MAX_MESSAGE = 32 * 1024 * 1024

type AuthStep = "none" | "plain-wait" | "login-user" | "login-pass"

const smtp = net.createServer((socket) => {
  const remote = `${socket.remoteAddress ?? "?"}:${socket.remotePort ?? "?"}`

  let pending = EMPTY // unprocessed bytes: complete/partial command lines, or DATA bytes
  let dataBuf = EMPTY // DATA accumulator; begins with a VIRTUAL "\r\n" (see DATA case)
  let inData = false
  let authStep: AuthStep = "none"
  let mailFrom: string | null = null
  let recipients: string[] = []

  const reply = (s: string) => socket.write(s)

  /**
   * Drains `pending`. Outside DATA mode it is CRLF line based; inside DATA mode
   * the raw buffer is scanned for the lone-`.` terminator, so a command line,
   * the DATA command and (part of) the message body can all arrive in one TCP
   * chunk and still be handled correctly.
   */
  function processBuffer(): void {
    while (true) {
      if (inData) {
        dataBuf = Buffer.concat([dataBuf, pending])
        pending = EMPTY
        if (dataBuf.length > MAX_MESSAGE) {
          inData = false
          dataBuf = EMPTY
          mailFrom = null
          recipients = []
          reply("552 Message too large\r\n")
          continue
        }
        const idx = dataBuf.indexOf(TERMINATOR)
        if (idx === -1) return // need more bytes
        // bytes [0,2) are the virtual leading CRLF: a "." as the very first
        // body line terminates an empty message, exactly like a real line "."
        const raw = dataBuf.subarray(2, Math.max(idx, 2)).toString("utf-8")
        pending = dataBuf.subarray(idx + TERMINATOR.length) // bytes after the terminator are commands again
        dataBuf = EMPTY
        inData = false
        // RFC 5321 dot-unstuffing: ".." at line start -> "."
        const message = raw.replace(/(^|\r\n)\.\./g, "$1.")
        parseAndStore(message, mailFrom ?? "", recipients)
        mailFrom = null // reset MAIL/RCPT state for the next message on this connection
        recipients = []
        reply("250 OK: queued\r\n")
        continue
      }

      const nl = pending.indexOf(0x0a) // \n
      if (nl === -1) {
        if (pending.length > MAX_CMD_LINE) {
          reply("500 Line too long\r\n")
          pending = EMPTY
        }
        return // wait for the rest of the line
      }
      const end = nl > 0 && pending[nl - 1] === 0x0d ? nl - 1 : nl // tolerate bare \n
      const line = pending.subarray(0, end).toString("utf-8")
      pending = pending.subarray(nl + 1)
      handleLine(line)
    }
  }

  function handleLine(line: string): void {
    const trimmed = line.trim()

    // "*" cancels any in-flight AUTH exchange
    if (trimmed === "*") {
      authStep = "none"
      reply("501 Authentication cancelled\r\n")
      return
    }
    // AUTH continuation lines are consumed by the auth state machine, not parsed as commands
    if (authStep === "plain-wait") {
      authStep = "none"
      reply("235 2.7.0 Accepted\r\n")
      return
    }
    if (authStep === "login-user") {
      authStep = "login-pass"
      reply("334 UGFzc3dvcmQ6\r\n")
      return
    }
    if (authStep === "login-pass") {
      authStep = "none"
      reply("235 2.7.0 Accepted\r\n")
      return
    }

    const vm = trimmed.match(/^([A-Za-z]+)(?:[ \t]+(.*))?$/)
    const verb = vm ? vm[1].toUpperCase() : ""
    const arg = vm ? (vm[2] ?? "") : ""

    switch (verb) {
      case "HELO":
        reply("250 OK\r\n")
        return
      case "EHLO":
        // plain-text capabilities — deliberately NO STARTTLS / PIPELINING
        reply("250-mail-catcher\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n")
        return
      case "STARTTLS":
        reply("454 TLS not available\r\n")
        return
      case "AUTH": {
        const m = arg.match(/^([A-Za-z0-9-]+)[ \t]*(.*)$/)
        if (!m) {
          reply("501 Syntax: AUTH mechanism\r\n")
          return
        }
        const mech = m[1].toUpperCase()
        const initial = m[2].trim()
        if (mech === "PLAIN") {
          if (initial && initial !== "=") {
            reply("235 2.7.0 Accepted\r\n")
          } else {
            authStep = "plain-wait" // initial response sent on the NEXT line
            reply("334 \r\n")
          }
          return
        }
        if (mech === "LOGIN") {
          authStep = "login-user"
          reply("334 VXNlcm5hbWU6\r\n")
          return
        }
        reply("504 Unrecognized authentication type\r\n")
        return
      }
      case "MAIL": {
        const m = arg.match(/^FROM[ \t]*:[ \t]*(.*)$/i)
        if (!m) {
          reply("501 Syntax: MAIL FROM:<address>\r\n")
          return
        }
        mailFrom = extractAddress(m[1])
        reply("250 OK\r\n")
        return
      }
      case "RCPT": {
        const m = arg.match(/^TO[ \t]*:[ \t]*(.*)$/i)
        if (!m) {
          reply("501 Syntax: RCPT TO:<address>\r\n")
          return
        }
        const rcpt = extractAddress(m[1])
        if (rcpt) recipients.push(rcpt)
        reply("250 OK\r\n")
        return
      }
      case "DATA":
        inData = true
        // virtual leading CRLF: makes a lone "." as the first body line a valid
        // terminator, and lets the \r\n.\r\n scan work across chunk boundaries
        dataBuf = Buffer.from("\r\n")
        reply("354 End data with <CR><LF>.<CR><LF>\r\n")
        return
      case "RSET":
        mailFrom = null
        recipients = []
        reply("250 OK\r\n")
        return
      case "NOOP":
        reply("250 OK\r\n")
        return
      case "QUIT":
        reply("221 Bye\r\n")
        socket.end()
        return
      case "VRFY":
        reply("252 Cannot VRFY user, but will accept mail\r\n")
        return
      case "HELP":
        reply("214 dev mail-catcher: HELO EHLO AUTH MAIL RCPT DATA RSET NOOP QUIT\r\n")
        return
      default:
        reply("500 Unrecognized\r\n")
        return
    }
  }

  socket.setTimeout(10 * 60_000) // drop dead connections after 10 idle minutes
  socket.on("timeout", () => {
    reply("421 Idle timeout\r\n")
    socket.destroy()
  })
  socket.on("error", () => {}) // swallow; "close" follows
  socket.on("data", (chunk: Buffer) => {
    try {
      pending = Buffer.concat([pending, chunk])
      processBuffer()
    } catch (e) {
      console.error(`[smtp] handler error (${remote}):`, e)
      try {
        reply("421 Internal error\r\n")
        socket.destroy()
      } catch {
        /* already gone */
      }
    }
  })

  console.log(`[smtp] connection from ${remote}`)
  reply("220 mail-catcher ESMTP ready\r\n")
})

smtp.on("error", (e) => {
  console.error("[smtp] FATAL listen error:", e)
  process.exit(1)
})
// v80 security fix: loopback-only bind — this is a dev-only harness whose
// /codes endpoint returns every captured OTP without auth; it must never be
// reachable from the network.
smtp.listen(SMTP_PORT, "127.0.0.1", () => {
  console.log(`[smtp] listening on 127.0.0.1:${SMTP_PORT}`)
})

// ── HTTP inspection API on :3026 (Bun.serve) ────────────────────────────────

const HTTP_PORT = 3026

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*",
}

const LANDING = `mail-catcher — dev-only SMTP sink for OTP e2e testing (NOT part of production)

  SMTP : 127.0.0.1:3025 (plain ESMTP, AUTH PLAIN/LOGIN — any credentials,
         no STARTTLS). Point nodemailer at
         { host: "127.0.0.1", port: 3025, secure: false, auth: { user, pass } }
  HTTP : this port (3026), CORS: Access-Control-Allow-Origin: *

Endpoints:
  GET    /health               -> { ok, total }     liveness + lifetime captured count
  GET    /last?to=<email>      -> { ok, email }     latest captured mail for that address (or null)
  GET    /list?to=<email>      -> { ok, emails }    all captured mail for that address, newest first
  GET    /codes?to=<email>     -> { ok, codes }     extracted 6-digit codes, newest first
  DELETE /clear?to=<email>     -> { ok }            clear one address (omit ?to to wipe everything)
  anything else                -> 404 { ok: false }

Through the preview gateway: /last?to=<email>&XTransformPort=3026

Recipients are matched by lowercased envelope RCPT address. Each address keeps
at most its 50 most recent mails. The code is the first standalone 6-digit
number found in the body (whole raw email as fallback). Storage is in-memory —
restarting the process (or a --hot reload) wipes it.
`

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2) + "\n", {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  })
}

/**
 * Raw query-string parser that does NOT treat "+" as a space (URLSearchParams
 * would mangle plus-addressed recipients like user+otp@example.com).
 */
function getParam(url: URL, name: string): string | null {
  const q = url.search.startsWith("?") ? url.search.slice(1) : ""
  for (const part of q.split("&")) {
    const eq = part.indexOf("=")
    const key = eq === -1 ? part : part.slice(0, eq)
    if (key === name) {
      const raw = eq === -1 ? "" : part.slice(eq + 1)
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return null
}

Bun.serve({
  // v80: loopback-only (see note above) — the API exposes captured codes.
  hostname: "127.0.0.1",
  port: HTTP_PORT,
  fetch(req) {
    try {
      const url = new URL(req.url)
      const path = url.pathname.replace(/\/+$/, "") || "/"
      const isGet = req.method === "GET" || req.method === "HEAD"
      const to = (getParam(url, "to") ?? "").trim().toLowerCase()

      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS })
      }

      if (isGet && path === "/") {
        return new Response(LANDING, {
          headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" },
        })
      }

      if (isGet && path === "/health") {
        return json({ ok: true, total: totalCaptured })
      }

      if (isGet && path === "/last") {
        if (!to) return json({ ok: false, error: "missing ?to=<email>" }, 400)
        const list = mailboxes.get(to) ?? []
        return json({ ok: true, email: list.length ? list[list.length - 1] : null })
      }

      if (isGet && path === "/list") {
        if (!to) return json({ ok: false, error: "missing ?to=<email>" }, 400)
        return json({ ok: true, emails: [...(mailboxes.get(to) ?? [])].reverse() })
      }

      if (isGet && path === "/codes") {
        if (!to) return json({ ok: false, error: "missing ?to=<email>" }, 400)
        const codes = [...(mailboxes.get(to) ?? [])]
          .reverse()
          .map((e) => e.code)
          .filter((c): c is string => c !== null)
        return json({ ok: true, codes })
      }

      if (req.method === "DELETE" && path === "/clear") {
        if (to) {
          mailboxes.delete(to)
        } else {
          mailboxes.clear()
          totalCaptured = 0
        }
        console.log(`[http] cleared ${to || "ALL mailboxes"}`)
        return json({ ok: true })
      }

      return json({ ok: false }, 404)
    } catch (e) {
      return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
    }
  },
})

console.log(`[http] listening on 0.0.0.0:${HTTP_PORT}`)
console.log(`[mail-catcher] dev-only service up — SMTP :${SMTP_PORT}, HTTP :${HTTP_PORT}`)
