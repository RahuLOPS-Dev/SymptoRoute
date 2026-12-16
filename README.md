# SymptoRoute — README (read this FIRST — written for humans AND AI agents)

**SymptoRoute** (https://symptoroute.embarko.app) is a medical symptom
self-triage web app for an academic / faculty-reviewed project, rebuilt from
the Prescripto UI. Patients describe symptoms in free text; a **dual-head
deep neural network (MLP v4, in-process TypeScript, `public/mlp-v4.json`)**
routes them to the right speciality (18 seeded) with a calibrated confidence,
under a deterministic emergency-rule layer that ALWAYS outranks the model.
The condition list (top-3, 713 diseases) stays on the validated v3 LogReg
disease head (`public/nb-model.json`).

**Hard faculty constraint: the ML part must NOT call any external AI API.**
Inference is pure in-process TypeScript. The only external services in the
whole app are Razorpay checkout (payments) and the OTP email chain
(SMTP/Resend — infrastructure, not AI).

**Deep context** (routing cascade, correction loop, deploy incidents, model
training): read `AGENTS-CONTEXT.md` next. Progress history: `PROGRESS.md`.
Full session history: `worklog.md`.

---

## THE rule (user directive)

After **EVERY** change — code, docs, config, anything:

```bash
bash scripts/backup-embarko.sh
```

One command, four backup layers (see below). It takes 10–15 min when it
deploys (remote build + swap verification); run it with a generous tool
timeout or detached:

```bash
( setsid bash scripts/backup-embarko.sh >> upload/backup-run.log 2>&1 < /dev/null & )
# then poll:  tail -f upload/backup-run.log   (until "BACKUP COMPLETE")
```

**Update this README (and AGENTS-CONTEXT.md) whenever the state changes.**
The backup script publishes both to the live site (see disaster recovery), so
they must never go stale.

---

## Current state

| Item | Value |
|---|---|
| Live app | https://symptoroute.embarko.app (claimed, permanent, appId in `embarko.json`) |
| Live behavior | Live = **v51** (2026-11-17: v50 = round-6 emergency interception + chat interactivity; v51 = live-FP hotfix + docs). On top of the v48 full-roster set (82 doctors / 20 specialities / staggered every-day shifts / 08:00–21:00 slots) and all earlier rounds: **8 new CRITICAL emergency rules** from Gemini's round-6 audit (snake bite→GP, overdose/poisoning→GP with tappable NPIC 1800-116-117, severe burns→General Surgeon, heat stroke→GP, button battery→Pediatricians, retinal detachment→Ophthalmologist, hypertensive crisis→Cardiologist, animal bite/rabies→GP) each with first-aid advisories and hardened FP guards, plus 2 bonus fixes (food-poisoning over-triage, stroke-rule word-order gap). **Chat interactivity layer** (all frontend): quick-start chips, contextual WHAT-NEXT? follow-up chips (severe → one-tap tel:108/112 + Book-specialist deep links; fallback → guided prefills), non-blocking queued composer, rotating pipeline-stage typing statuses, SymptoRoute AI avatar + timestamps, error retry chips, smart scroll with jump-to-latest pill, 1000-char counter. **2026-11-17 hotfix** (live FP verification caught it): EMERGENCIES substring gerund traps removed — "severe burning when I urinate" was misrouted as a severe burn; UTI rule now covers qualifier-less dysuria (verb forms, pee/passing-water) → Urologist moderate. round6 gate now 56/52→**56/56** |
| OTP delivery | **WORKING on production** — codes go out from `SymptoRoute <noreply@symptoroute.embarko.app>` via direct-to-MX (owner-confirmed receipt; Gmail accepts the envelope). No SPF/DKIM exists on the subdomain (Embarko controls DNS), so strict receivers may spam-folder the mail — attaching real SMTP (Admin → Settings) remains the upgrade path. The dev sandbox still blocks outbound port 25 (local requests honestly 503) |
| Deploy token | PRESENT (~/.embarko/credentials, bare first line, chmod 600 — re-provided by the user 2026-11-17 after another sandbox reset; used successfully for the v50/v51 deploys) |
| Local tree | = v51 content (deployed live, byte-for-byte); local dev: `bash scripts/start-dev.sh` → http://localhost:3000. NOTE: the local dev DB loses its seed on sandbox restores — if every HTTP route returns General physician, re-run `bun run prisma/scripts/seed.ts` (live is unaffected: boot.ts auto-seeds) |
| Gates | gold-gate 20/20, gemini-30 30/30 + 4/4 acuity, hardcore-30 30/30 hermetic + HTTP, fp-probes 19/19, round3-probes 17/17, round4-probes 21/21, round5-probes 20/20, **round6-probes 56/56** (full-pipeline incl. the 2026-11-17 UTI/burn FP regression set), pipeline-review 30/30 + 1509-input crash, mlp-safety-probes 9/9, user40 39/40 (#22 bleeding gums → Dentist, #15 muscle-cramps model limit pre-existing), lint clean |
| Deploy gateway note | 2026-11-17: two ~44MB deploy tarballs were dropped with a bare "Client Closed Request" (v49's ~42MB had passed the day before). `backup-embarko.sh` now DIETS the deploy tarball (drops qa/ + scripts/ — never served, always inside latest.zip for DR; ~7MB) and supports `SKIP_PREVIOUS_ZIP=1` for tight windows. The local zip + /tmp snapshot + git layers keep the FULL set |
| Source of truth | **The LIVE URL, not the sandbox** (user directive 2026-11-14): version numbering continues from `max(local upload/, live /docs/RESTORE.md)`; `previous.zip` is sourced from the live build when missing locally |

The exact version of the last successful deploy is always in the live
`/docs/RESTORE.md` manifest — trust it over this table if they disagree.
Open item (downgraded to optional): OTP delivery already works on production
directly from `noreply@symptoroute.embarko.app`; attach an SMTP account
(Admin → Settings) only if reliable inbox placement (no spam-foldering,
SPF/DKIM) is needed.

---

## Sandbox wiped? Disaster recovery (works from ANY fresh machine, NO token needed)

The **live app is the source of truth** — it serves its own full source and
docs as static files (built into every deploy since v29):

```bash
# 1. Instant context for any AI agent:
curl https://symptoroute.embarko.app/docs/AGENTS-CONTEXT.md
curl https://symptoroute.embarko.app/docs/README.md

# 2. What source builds are fetchable (updated + previous):
curl https://symptoroute.embarko.app/source-backup/MANIFEST.json

# 3. Full source of the exact deployed build (verified working — this is the
#    exact path that rebuilt this sandbox on 2026-11-13):
curl -fL -o src.zip https://symptoroute.embarko.app/source-backup/latest.zip
#    (the build that was live immediately before this one:
#     .../source-backup/previous.zip — see MANIFEST.json for its version)

# 4. Restore into the project dir and rebuild the environment:
cd /home/z/my-project          # create it if it doesn't exist
unzip -oq /path/to/src.zip
bash scripts/restore-sandbox.sh   # .env + bun install + db + seed + dev server
```

`scripts/restore-sandbox.sh` is inside the zip, so step 4 works right after
step 3. It is idempotent (safe on a healthy sandbox). Manual steps, if you
prefer: see `/docs/RESTORE.md` on the live site.

**The Embarko deploy token is deliberately NEVER backed up anywhere.**
After a wipe, ask the user for a fresh token, save it as the BARE first line
of `~/.embarko/credentials` (`chmod 600`), then re-run
`bash scripts/backup-embarko.sh` to complete the live layer. Never echo,
commit, stage, or log the token.

---

## The four backup layers (why this survives anything)

1. **LIVE (Embarko)** — the deployed app itself + `/source-backup/`
   (since v35: `latest.zip` = updated build, `previous.zip` = the build that
   was live before it, and `MANIFEST.json` index — previous AND updated both
   fetchable token-free; exactly 2 zips, a larger set timed out the deploy
   gateway on 2026-11-14) + `/docs/*` it serves. Survives the sandbox, the
   machine, everything. Requires the token only to WRITE (deploy); reading
   is public.
2. **`upload/symptoroute-vN.zip`** — local zip of the clean source, one per
   version (survived every wipe so far — the upload dir is cloud-synced).
3. **`/tmp/my-project/`** — mirror of the stage, refreshed every backup
   (outlived every project-dir wipe so far; gone on container restart).
4. **git** (`.git`) — source-only history, one commit per backup.

Restore priority: newest local zip → `/tmp/my-project` → live `latest.zip`
(`scripts/restore-sandbox.sh` applies exactly this order automatically).

---

## Facts every agent needs

- **Dev server**: `bash scripts/start-dev.sh` (port 3000; double-fork orphan
  so it survives tool-call teardown — plain `nohup` gets SIGKILLed). Log:
  `dev.log` (read the tail only).
- **Lint**: `bun run lint`. **Gates**: `bun run scripts/gold-gate.ts` (20/20)
  and `bun run scripts/pipeline-review.ts` (30/30) — keep both green.
- **DB**: SQLite at `db/custom.db` (`DATABASE_URL` in `.env`). Seed is
  idempotent (upserts): `bun run prisma/scripts/seed.ts`. Schema edits:
  `bunx prisma db push`. After `bun install` / restores, `prisma generate`
  runs via postinstall — a stale client makes /api/corrections 500.
- **`.env`** (dev): `DATABASE_URL=file:./db/custom.db` +
  `DOCTOR_SESSION_SECRET=<any hex>`. Template: `.env.example`. Never staged,
  zipped, committed, or deployed.
- **Test credentials** (demo values): doctor panel
  `richard.james@symptoroute.dev` / `symptoroute-demo`; admin panel — email
  deliberately not published in the docs (v83: it is the seed's hardcoded
  admin upsert key) / `ADMIN_PASSWORD` env (compiled scrypt-hash fallback if
  unset — set a strong unique value before a real demo). Patients log in
  with an emailed 6-digit code or email+password.
- **Deploy conventions**: exact app name `symptoroute`, token-authenticated,
  never anonymous. `app_id_mismatch` → clear `appId` in `embarko.json`,
  redeploy. "The token was rejected" → transient; verify + retry once.
  "Deploy succeeded" proves nothing — the script verifies the swap via
  `/api/boot-log` + a canary request. Full incident history: AGENTS-CONTEXT.md.
- **OTP email delivery** (v29): admin panel → Settings (SMTP stored in DB,
  survives redeploys) → env SMTP → Resend API → direct-MX. Codes are
  email-only, never disclosed in any response. In the dev sandbox outbound
  mail is blocked, so OTP requests honestly return 503 until a mail account
  is attached.

## What the backup zip contains — and never contains

Contains: `src/ prisma/ public/ qa/ scripts/ tests/ examples/ mini-services/`
root configs, `.env.example`, these docs.
Never: `.env`, `db/`, `node_modules/`, `.next/`, `upload/`, `.git/`,
`skills/`, any token. The live `/source-backup/latest.zip` is exactly this
zip, so fetching it leaks no secrets by construction.
