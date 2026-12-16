# mail-catcher (dev-only)

A tiny **dev-only mail catcher for sandbox OTP testing**. The sandbox blocks
outbound SMTP (port 25), so the app's OTP emails can't reach a real mailbox —
this service captures them locally instead, letting auth flows be verified
end-to-end with plain `curl`.

> **NOT part of the production deploy.** This is a testing tool, never linked
> from the product UI. The product itself never exposes OTP codes; only this
> catcher reveals them, for QA, inside the sandbox.

One Bun process, two listeners:

- **SMTP on `127.0.0.1:3025`** — minimal plain-ESMTP server (no STARTTLS).
  `AUTH PLAIN` / `AUTH LOGIN` accept any credentials, so the app's nodemailer
  transport works unchanged:
  `{ host: "127.0.0.1", port: 3025, secure: false, auth: { user: "...", pass: "..." } }`
- **HTTP on `127.0.0.1:3026`** — inspection API, CORS `Access-Control-Allow-Origin: *`
  (readable from anywhere during testing).

## Run

```sh
cd mini-services/mail-catcher
bun run dev        # = bun --hot index.ts
```

Note for this sandbox: the agent shell reaps background jobs when a command
ends, so to leave the service running use the double-fork form (detaches and
reparents to init):

```sh
cd /home/z/my-project/mini-services/mail-catcher \
  && ( setsid nohup bun run dev > /tmp/mail-catcher.log 2>&1 < /dev/null & )
```

To point the app's mailer at it, set the admin-panel SMTP config (or env
`SMTP_HOST=127.0.0.1`, `SMTP_PORT=3025`, `SMTP_USER=dev`, `SMTP_PASS=dev`,
`MAIL_FROM=...`) — credentials are never validated.

## HTTP API

| Endpoint                   | Response                                              |
| -------------------------- | ----------------------------------------------------- |
| `GET /health`              | `{ ok: true, total }` — liveness + lifetime captured count |
| `GET /last?to=<email>`     | `{ ok: true, email }` — latest captured mail or `null` |
| `GET /list?to=<email>`     | `{ ok: true, emails }` — all captured mail, newest first |
| `GET /codes?to=<email>`    | `{ ok: true, codes }` — extracted 6-digit codes, newest first |
| `DELETE /clear?to=<email>` | `{ ok: true }` — clear one address (no `to` = clear everything) |
| anything else              | `404 { ok: false }`                                    |

`GET /` serves a human-readable summary of the endpoints.

Through the preview gateway the HTTP API is reachable at:
`/last?to=<email>&XTransformPort=3026`

## Behaviour notes

- Recipients are keyed by **lowercased envelope `RCPT TO` address**; each
  address keeps at most its **50 most recent** mails (oldest dropped).
- The OTP code is the **first standalone 6-digit number** (`\b\d{6}\b`) found
  in the message **body**, falling back to the whole raw email.
- `Subject:` is RFC 2047-decoded (best effort: `=?utf-8?B?...?=` / `?Q?`).
- Storage is **in-memory only** — restarting the process (or a `bun --hot`
  reload) wipes everything. `total` counts captured messages since start (or
  since the last full `DELETE /clear`).
- SMTP edge cases handled: commands + `DATA` + body arriving in a single TCP
  chunk, `\r\n.\r\n` terminator split across chunks, dot-unstuffing (`..` → `.`),
  multiple messages per connection (MAIL/RCPT state resets after each).
