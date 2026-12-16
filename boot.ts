/**
 * boot.ts — Embarko start command (invoked by package.json "start": "bun run boot.ts").
 *
 * WHY THIS EXISTS (2026-11-11 incident): deploys v12–v15 build fine but the
 * app is marked "crashed" ~60s after boot on Embarko, with no runtime logs
 * exposed, while the identical code/build/start chain runs perfectly locally
 * (soak-tested, bun 1.3.14 and 1.4.4, fresh and populated DATA_DIR).
 *
 * This boot supervisor is PURE BUN (no bash, no curl — the runtime image may
 * lack both) and gives us ground truth:
 *   • every step beacons out via fetch() to a webhook bin (outbound HTTP)
 *   • a heartbeat every 10s reports whether the SERVER child is alive
 *   • db push / seed failures are logged but non-fatal
 *   • the boot log is written to $DATA_DIR/boot.log and served at
 *     GET /api/boot-log while the app is up
 */
const DATA = process.env.DATA_DIR || "/tmp"
process.env.DATABASE_URL = `file:${DATA}/custom.db`

const BEACON = "https://symptoroute-beacon.embarko.app/b"
const bootLog: string[] = []

function log(line: string): void {
  bootLog.push(line)
  console.log(line)
}

async function beacon(msg: string): Promise<void> {
  try {
    const ctl = new AbortController()
    setTimeout(() => ctl.abort(), 5000).unref?.()
    await fetch(BEACON, { method: "POST", body: `[embarko] ${msg}`, signal: ctl.signal })
  } catch {
    /* beacons must never break the boot */
  }
}

async function run(
  cmd: string,
  args: string[]
): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(cmd === "bun" ? [process.execPath, ...args] : [cmd, ...args], {
    cwd: process.cwd(),
    env: process.env as unknown as Record<string, string>,
    stdout: "pipe",
    stderr: "pipe",
  })
  const outP = new Response(proc.stdout).text().catch(() => "")
  const errP = new Response(proc.stderr).text().catch(() => "")
  const code = await proc.exited
  const [out, err] = await Promise.all([outP, errP])
  return { code: typeof code === "number" ? code : -1, out: (out + err).slice(-900) }
}

async function writeBootLog(): Promise<void> {
  try {
    await Bun.write(`${DATA}/boot.log`, bootLog.join("\n") + "\n")
  } catch {
    /* read-only data dir would be a strong clue — surfaced via beacons */
  }
}

async function main(): Promise<void> {
  const started = new Date().toISOString()
  log(`=== SymptoRoute boot @ ${started} ===`)
  log(`DATA_DIR=${process.env.DATA_DIR ?? "<unset>"}  PORT=${process.env.PORT ?? "<unset>"}`)
  await beacon(
    `BOOT-START bun=${Bun.version} port=${process.env.PORT ?? "<unset>"} data=${DATA} pid=${process.pid}`
  )

  // ── step 0/4: DOCTOR_SESSION_SECRET (generate + persist when missing) ──
  // Production deploys carry no .env (tarballs exclude it), so the secret
  // must come from somewhere or doctor-panel login 500s on token signing.
  // Generated ONCE and persisted in DATA_DIR so doctor tokens survive
  // restarts/redeploys of the same app (stateless HMAC — a rotating secret
  // would log every doctor out on each boot). The file is private app
  // storage, never web-served.
  if (!process.env.DOCTOR_SESSION_SECRET) {
    try {
      const secretFile = `${DATA}/doctor-session-secret`
      let secret = ""
      try {
        secret = (await Bun.file(secretFile).text()).trim()
      } catch {
        /* first boot — file doesn't exist yet */
      }
      if (!/^[0-9a-f]{64}$/.test(secret)) {
        secret = Array.from(crypto.getRandomValues(new Uint8Array(32)))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
        await Bun.write(secretFile, secret + "\n")
        log("[boot] generated a new DOCTOR_SESSION_SECRET (persisted in DATA_DIR)")
      } else {
        log("[boot] loaded the persisted DOCTOR_SESSION_SECRET from DATA_DIR")
      }
      process.env.DOCTOR_SESSION_SECRET = secret
    } catch (e) {
      // Read-only data dir: log loudly, keep going — doctor login will fail
      // with the clear "secret not set" error from src/lib/auth.ts instead
      // of a raw crypto crash.
      log(`[boot] WARNING: could not provision DOCTOR_SESSION_SECRET: ${e}`)
    }
  }
  await writeBootLog()

  // ── step 1/3: prisma db push (non-fatal) ──
  log("--- step 1/3: prisma db push ---")
  const push = await run("./node_modules/.bin/prisma", [
    "db",
    "push",
    "--accept-data-loss",
    "--skip-generate",
  ])
  log(`[boot] db push exit code: ${push.code}`)
  log(push.out)
  await beacon(`STEP-DB-PUSH exit=${push.code} out=${JSON.stringify(push.out.slice(-400))}`)

  // ── step 2/3: seed (non-fatal) ──
  log("--- step 2/3: seed ---")
  const seed = await run(process.execPath, ["run", "prisma/scripts/seed.ts"])
  log(`[boot] seed exit code: ${seed.code}`)
  log(seed.out)
  await beacon(`STEP-SEED exit=${seed.code} out=${JSON.stringify(seed.out.slice(-400))}`)

  await writeBootLog()

  // ── step 3/3: the server (this process becomes its supervisor) ──
  log("--- step 3/3: launching standalone server (NODE_ENV=production) ---")
  await beacon(`SERVER-LAUNCH ${new Date().toISOString()}`)

  const server = Bun.spawn([process.execPath, ".next/standalone/server.js"], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "production" } as unknown as Record<string, string>,
    stdout: "pipe",
    stderr: "pipe",
  })

  // v64: tee the server's output to THIS process's stdout while it arrives,
  // so runtime diagnostics (e.g. the mailer's "[otp] delivery failed" lines)
  // land in the container log and Embarko's `logs` endpoint — previously the
  // output was captured but only written to the boot log at server EXIT.
  async function tee(stream: ReadableStream<Uint8Array>): Promise<string> {
    let buf = ""
    try {
      const reader = stream.getReader()
      const dec = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const text = dec.decode(value, { stream: true })
        buf += text
        process.stdout.write(text)
      }
    } catch {
      /* stream torn down — keep whatever was captured */
    }
    return buf
  }
  const serverOutP = tee(server.stdout)
  const serverErrP = tee(server.stderr)

  // Heartbeat: reports server liveness every 10s. When these stop (or flip to
  // DEAD), we know exactly when/how the server died inside the container.
  let beats = 0
  const hb = setInterval(() => {
    beats += 1
    void beacon(`HEARTBEAT n=${beats} serverAlive=${server.exitCode === null}`)
  }, 10_000)
  hb.unref?.()

  const code = await server.exited
  clearInterval(hb)
  const [serverOut, serverErr] = await Promise.all([serverOutP, serverErrP])
  log(`[boot] server exited with code ${code} after ${beats} heartbeats`)
  log("server output:\n" + (serverOut + serverErr).slice(-900))
  await writeBootLog()
  await beacon(
    `SERVER-EXITED code=${code} after=${beats}beats out=${JSON.stringify(
      (serverOut + serverErr).slice(-400)
    )}`
  )
  process.exit(typeof code === "number" ? code : 1)
}

void main()
