# AGENTS-CONTEXT.md — READ THIS FIRST

> **For any AI agent (or new chat) picking up this project.** This file is the
> canonical context. It is deployed with every Embarko backup, included in
> every `upload/symptoroute-vN.zip`, AND served live at
> https://symptoroute.embarko.app/docs/AGENTS-CONTEXT.md — so it survives
> sandbox wipes. Last updated: **v29.1, 2026-11-13 (self-serve disaster
> recovery: the live app now serves its own source zip + these docs;
> restore script; README as the agent entry point)**.

## What this project is

**SymptoRoute** (rebuilt from the Prescripto UI) — a medical symptom
self-triage web app for an **academic/faculty-reviewed project**. Patients
describe symptoms in free text; a dual-head logistic-regression model routes
them to the right speciality (18 seeded specialities) and condition (713
diseases), with a deterministic emergency-rule layer that ALWAYS outranks the
model.

**Hard faculty constraint: the ML part must NOT call any external AI API.**
Verified by full-codebase audit (v20): zero AI SDK dependencies, zero external
calls in the inference path. Inference is pure in-process TypeScript:

- `public/nb-model.json` (~2.3 MB) — trained offline (Kaggle notebook,
  `scripts/kaggle-train-model.py`), LogReg v3 dual heads
- `src/lib/nb-predict.ts` — loads the JSON, scores intercept + Σ coef →
  softmax, exactly mirroring sklearn's multinomial LogisticRegression
- `src/lib/symptom-rules.ts`, `red-flags.ts`, `input-safety.ts` — rule-based
  extraction, emergency detection, abuse/injection guards

The ONLY external service in the whole app is Razorpay checkout (payments,
Prescripto heritage — not ML).

## Routing cascade (order is a safety invariant)

`POST /api/symptom/analyze` (`src/app/api/symptom/analyze/route.ts`) — the
route is a thin response builder; the cascade itself lives in ONE function,
`decideRoute()` in `src/lib/symptom-pipeline.ts`, which the route, the gold
gate and the acceptance harness all call:

1. **Input sanity guard** — profanity/injection/length caps → graceful refusal
2. **Cardiac override** (inside nb-predict, typo-tolerant: "chest pian" counts) → Cardiologist, severe
3. **Red-flag rules** (`red-flags.ts`) — stroke, breast lump, DKA, ectopic pregnancy, breathing difficulty, sick child… can NEVER be overridden or learned away
4. **Emergency keywords** (`matchEmergency` in symptom-rules.ts) — overdose, choking, severe bleeding, suicidality… run BEFORE the model (2026-11-13 review fix: the model used to intercept "overdose + dizzy + sleepy" as hypoglycemia)
5. **Correction override** (`corrections.ts`) — doctor/admin-approved corrections, deterministic (see below); never above any safety layer
6. **Statistical model** (LogReg v3) — with real confidence; below gate → fallback
7. **Rule-based routing** (`symptom-rules.ts`) — disease topics + injuries under the symptom gate
8. **Conversational fallback** — non-medical chat OR medical-but-vague → General physician

`routing_source` in the response: `safety-rule` (layers 2-4 + 7),
`correction-override`, `model`, `fallback`. decideRoute's own finer-grained
`source` ("cardiac-rule" | "red-flag" | "emergency-rule" | …) is what the
gates assert on.

## The learning-from-corrections loop (COMPLETE as of v20)

The app learns from its mistakes in two layers:

**Layer 1 — deterministic override (always on):**
patient sees a wrong answer → thumbs-down + "what was it actually?" form →
row lands in the `Correction` table as `pending` → a doctor or admin reviews
it in their panel's **Corrections tab** → on **approve** the row goes live in
the analyze cascade (step 4 above) *the same second* (cache invalidated) —
the same presentation can never be misrouted again. Matching: exact
normalized text, or symptom-set Jaccard ≥ 0.8 with ≥2 symptoms both sides.

**Layer 2 — periodic retraining (offline, gated):**
`bash scripts/retrain-validate.sh` exports ONLY approved rows to
`scripts/approved-corrections.csv` (patients' unreviewed/rejected feedback
physically cannot reach the training file — anti-poisoning by construction),
checks the ≥50 threshold, and can run `scripts/gold-gate.ts` — the 20-case
zero-regression gold set (`scripts/symptom_cases_20.csv`). A candidate model
replaces `public/nb-model.json` ONLY on a clean 20/20 gate. Nothing
auto-deploys.

**Trust model (separation of powers):**
- patients = weak signal: rate-limited (5/hour), always pending, never auto-applied
- doctors = strong signal: can review patient feedback, but their OWN filings need admin approval (a compromised doctor account cannot launder its rows)
- admins = trust root: may approve anything; their own filings auto-approve

**Red-flag rules always run BEFORE the override layer** — no correction can
ever redirect an emergency.

## Key files map

```
src/lib/symptom-pipeline.ts              ← decideRoute(): THE cascade (route + gates call it)
src/app/api/symptom/analyze/route.ts   ← thin response builder over decideRoute
src/app/api/symptom/feedback/route.ts ← patient feedback capture (weak signal)
src/app/api/corrections/route.ts      ← review queue GET + clinician POST
src/app/api/corrections/[id]/route.ts ← approve/reject PATCH (separation of powers)
src/lib/nb-predict.ts                 ← in-process LogReg inference (NO API) + cardiac override
src/lib/red-flags.ts                  ← emergency rules (never overridable)
src/lib/symptom-rules.ts              ← emergencies + disease topics + injury rules + fallback
src/lib/input-safety.ts               ← abuse/injection guard
src/lib/corrections.ts                ← override matching + rate limiting + cache
src/lib/otp.ts                       ← OTP core: CSPRNG codes, scrypt hashes, rate limits
src/lib/mailer.ts                    ← email-only delivery chain (admin SMTP > env > Resend > direct-MX)
src/app/api/auth/otp/request/route.ts  ← send-the-code endpoint (email only, no disclosure)
src/app/api/auth/otp/verify/route.ts   ← verify + find-or-create account + session (admin blocked)
src/app/api/admin/settings/route.ts    ← SMTP settings CRUD (AppConfig row, admin-only)
src/app/api/admin/settings/test/route.ts ← test email through the delivery chain
src/app/api/auth/otp/request/route.ts  ← send-the-code endpoint (generic response, demo disclosure)
src/app/api/auth/otp/verify/route.ts   ← verify + find-or-create account + session (admin blocked)
src/lib/care-plans.ts                 ← condition-specific care plans
src/components/prescripto/views/corrections-review.tsx ← shared review UI
src/components/prescripto/views/symptom-checker-view.tsx ← patient chat + feedback UI
prisma/schema.prisma                  ← User/Doctor/Appointment/Session/ChatMessage/Correction/OtpCode
boot.ts                               ← Embarko boot supervisor (db push, seed, secret, server)
scripts/backup-embarko.sh             ← THE backup+deploy command (see below)
scripts/restore-sandbox.sh            ← ONE command to rebuild a wiped sandbox (zip/tmp/live)
scripts/gold-gate.ts                  ← 20-case zero-regression gate (uses decideRoute)
scripts/pipeline-review.ts            ← 30-case acceptance harness from the external review
scripts/claude-audit-probe.ts         ← ground-truth probe for review claims (before/after diffs)
scripts/export-approved-corrections.ts← retraining data tap (approved only)
scripts/retrain-validate.sh           ← retrain orchestrator (bash, not bun)
```

## Test credentials (demo values, not secrets)

- Patient login: **two co-equal tabs** — Email code (default; the 6-digit code
  goes to the address BY EMAIL ONLY and is never shown in the app) and
  Password (classic Sign in / Create account). OTP-created accounts have NO
  usable password (random hash); password accounts can also use the code tab.
- Doctor panel: `richard.james@symptoroute.dev` / `symptoroute-demo`
- Admin panel: email deliberately not published in the docs (v83 — the
  admin email is half the credential pair; it is the seed's hardcoded admin
  upsert key) / `ADMIN_PASSWORD` env — compiled scrypt-hash fallback if
  unset, so set a strong unique value before a real demo

## Passwordless OTP login (v28→v29)

`POST /api/auth/otp/request` (email + optional name) generates a 6-digit
CSPRNG code and delivers it **by email only** — it is NEVER in any API
response or the UI (the v28 demo-inbox disclosure was removed in v29 per the
owner's directive). `POST /api/auth/otp/verify` consumes it, auto-creates the
account on first success, and issues a NORMAL 30-day `Session` token.

**v29 changes (owner directives):**
- code delivered to the user's real email; user types it themselves
- users with passwords get a proper visible login panel (tabs, not a link)
- NO security internals in the frontend: no attempt counts, no countdowns,
  no rate-limit/expiry text — all error messages are generic

Security properties (`src/lib/otp.ts` + routes):

- crypto.randomInt codes, stored only as salted scrypt hashes, timing-safe
- 10-min expiry, single use, max 5 wrong attempts, resend invalidates old codes
- rate limits (in-memory): 1/60s per email, 5/h per email, 10/h per IP
- generic responses (never reveal account existence or mechanics)
- role="admin" refused OTP login (403) — the admin panel is password-only
- code rows are persisted only AFTER successful delivery (no phantom codes);
  delivery failure → honest 503 → user is pointed to the password tab

**Email delivery chain** (`src/lib/mailer.ts`, first success wins):
1. SMTP saved in the ADMIN PANEL → Settings (AppConfig "smtp" DB row; survives
   redeploys; the intended way — .env never reaches Embarko)
2. SMTP env vars (SMTP_HOST/PORT/USER/PASS + MAIL_FROM)
3. Resend HTTP API (RESEND_API_KEY + OTP_FROM_EMAIL) — plain infrastructure,
   same class as Razorpay, NOT an AI service (faculty constraint untouched)
4. Direct-to-MX port 25 last resort — **VERIFIED WORKING on the Embarko
   runtime (2026-11-13)**: the owner received a real OTP code from
   `SymptoRoute <noreply@symptoroute.embarko.app>`, and the admin test-send
   to a Gmail MX got `550 no such user` for a made-up mailbox — i.e. the
   connection and envelope are ACCEPTED; only nonexistent recipients bounce.
   Caveats: no SPF/DKIM on the app subdomain (Embarko controls that DNS), so
   strict receivers may spam-folder it; the dev sandbox blocks port 25 so
   local requests honestly 503. Diagnostic: probes to invented addresses
   fail with 550 — that means the transport WORKS; only real mailboxes can
   prove delivery (use the admin test-send for the raw error).

The admin Settings tab also has a test-send that reports the full failure
chain (e.g. `admin-smtp: <err>; direct-mx: <err>`) for diagnosing bad
credentials. The login view has two co-equal tabs (Email code / Password);
no countdowns, no security text.

## Deploy & backup convention (THE rule: run after every change)

```bash
bash scripts/backup-embarko.sh
```

Takes **10-15 minutes end-to-end** (remote build + status polling). Run it with a
generous tool timeout, or detached so it survives the tool call:
`( setsid bash scripts/backup-embarko.sh >> upload/backup-run.log 2>&1 < /dev/null & )`
then poll that log until it prints `BACKUP COMPLETE`.

What it does:
1. reads the deploy token from `~/.embarko/credentials` (never committed)
2. picks the next version as `max(local upload/ vN, LIVE /docs/RESTORE.md vN)
   + 1` — the LIVE URL is the source of truth (user directive 2026-11-14:
   "don't rely on the sandbox"), so a sandbox restored from the live zip
   (empty upload/) continues the sequence instead of restarting at v1
3. stages the clean source (excludes .env, db/, node_modules, .next, upload/,
   skills/, tool dirs — see the rsync in the script; root-anchored dir excludes
   so `src/app/api/admin/` survives)
4. writes `public/docs/` into the stage: README, AGENTS-CONTEXT, PROGRESS,
   worklog + a generated RESTORE.md manifest — the LIVE app serves them at
   `/docs/*` (token-free context for any wiped machine / AI agent)
5. zips to `upload/symptoroute-vN.zip` (LOCAL backup), then copies that zip
   into the stage as `public/source-backup/latest.zip` (UPDATED) PLUS
   `previous.zip` = the build that was live right before this deploy
   (sourced from local upload/ or fetched back from LIVE on a restored
   sandbox) and `MANIFEST.json` (index of both) — so the LIVE app serves
   its OWN FULL SOURCE, previous AND updated, at `/source-backup/*`
   (zip is created before the copies, so no self-nesting; EXACTLY 2 zips —
   a 4-zip window timed out the deploy gateway on 2026-11-14, ~33MB
   upload; do not regress)
6. mirrors the stage to `/tmp/my-project/` + `/tmp/symptoroute-latest.zip`
   (third layer — /tmp survived every sandbox wipe so far) and git-commits
   the source tree (fourth layer, source-only history)
7. deploys to Embarko with the token (LIVE backup): `bash ~/.agents/skills/embarko-deploy/scripts/deploy.sh <stage> <app> vN-<timestamp>`, then syncs the appId it wrote into the stage back to the root `embarko.json`
8. smoke-tests the live URL, verifies the INSTANCE SWAP (boot-log timestamp +
   chest-pain canary), and verifies `/docs/*` + every `/source-backup/*` file
   (latest.zip, previous.zip, MANIFEST.json) actually serve (their 200s
   double as the v29+ canary)

After any wipe: `bash scripts/restore-sandbox.sh` rebuilds everything from
the best surviving layer (newest local zip → /tmp/my-project → live
latest.zip). README.md is the entry-point doc — update it (and this file)
whenever the state changes; both are re-published to the live site on every
backup, so they must never go stale.

**The deploy skill** (if missing): `git clone --depth 1 https://github.com/embarko-ai/skill.git ~/.agents/skills/embarko-deploy`

### Deploy auth & app identity (read before deploying)

- **App**: https://symptoroute.embarko.app — **claimed, permanent, owned by
  the user's Embarko account**. Deploys always go out under the exact name
  `symptoroute` (user directive) with the user's deploy token.
- **Token**: `~/.embarko/credentials` — bare token on line 1, chmod 600,
  never committed, never staged, never printed. backup-embarko.sh exports it
  as DEPLOY_TOKEN; the deploy skill sends it as an Authorization Bearer
  header (and can read the credentials file itself as a fallback).
- **appId handling**: `embarko.json` (root) records which app the last
  successful deploy targeted; the platform reads it from the upload and
  REFUSES a name/id mismatch (`app_id_mismatch`). backup-embarko.sh syncs
  the appId deploy.sh writes into the stage back to the root after every
  successful deploy. History: the v21 deploy was refused because the staged
  embarko.json still carried the v20 rescue app's (symptoroute2) appId;
  fixed in v22 by deploying with no appId (name + token match the claimed
  app). If `app_id_mismatch` ever appears again: remove `appId` from
  embarko.json and redeploy by name.
- **symptoroute2** (https://symptoroute2.embarko.app): the v20 anonymous
  rescue app — claimed by the user, never renamed — is REDUNDANT since v22:
  the canonical app now carries all of its content. The user may delete it
  in the Embarko dashboard anytime; do NOT deploy to it.
- **No anonymous fallback, ever**: the name `symptoroute` is claimed, so an
  anonymous deploy of that name is REFUSED by the platform. If the token
  goes missing again (another sandbox wipe), backup-embarko.sh still writes
  the local zip + /tmp snapshot, then STOPS before deploying and prints the
  fix: ask the user for a fresh token, save it as the bare first line of
  `~/.embarko/credentials` (chmod 600), re-run `bash scripts/backup-embarko.sh`.
  NEVER deploy a temporary/anonymous side app again.

### Embarko build facts (do not regress)

- `postinstall: prisma generate` — REQUIRED or build fails on `.prisma/client`
- **STUCK-SWAP INCIDENT (v25, 2026-11-13)**: a deploy can report
  `deploy.status: success` and deploy.sh can print "Deploy succeeded" while
  the OLD instance keeps serving — deploy.sh's poll watches the APP-level
  status ("live" = something serves), not THIS deployment's swap. v25 built
  fine but never swapped (25+ min, old boot timestamp in /api/boot-log);
  redeploying the same content as v26 swapped normally ~8 min later. LESSON:
  "Deploy succeeded" proves NOTHING — verify the swap by watching
  /api/boot-log's timestamp go past the deploy time AND probing a canary
  request that only the new code answers correctly (backup-embarko.sh now
  does both). If a swap is stuck: just redeploy once.
- `/apps/<name>/logs?stream=stdout|stderr` (with the token) shows the RUNNING
  alloc's logs — useful for diagnosing crash-loops vs stuck deploys
- `start` runs `boot.ts`: sets `DATABASE_URL=file:$DATA_DIR/custom.db`,
  provisions `DOCTOR_SESSION_SECRET` (generates once, persists in DATA_DIR —
  production has no .env), runs `db push` + seed, then launches the standalone
  server with a 10s heartbeat beacon
- every redeploy's `db push` against the existing production DB prints a
  benign "data loss" warning about dropping `_litestream_seq` — that is
  Embarko's Litestream replication bookkeeping table, NOT application data;
  db push exits 0 and all app rows survive (verified v22: 49 doctors + admin
  intact, same doctor ids)
- `.env` is NEVER staged (local absolute paths break production)
- `bun run build` is never run locally in the dev sandbox; Embarko's remote
  build is the only production build

## Dev environment facts (this sandbox)

- `bash scripts/start-dev.sh` starts the dev server on :3000 so it SURVIVES
  tool-call teardown (double-fork orphan; plain `nohup bun run dev &` gets
  SIGKILLed when the tool call ends)
- dev log: `dev.log` (read the tail only)
- `bun run lint` — ESLint; keep it clean
- `bun run scripts/gold-gate.ts` — the 20-case gate; keep it 20/20
- DB: SQLite at `db/custom.db` (`DATABASE_URL` in `.env`);
  `bunx prisma db push` after schema edits
- The dev `.env` additionally needs `DOCTOR_SESSION_SECRET` (any hex string)
  for doctor-panel login

## External-review integration (Claude, 2026-11-13 — the pattern to reuse)

The user periodically has an external AI review the app and sends back
findings. The INTEGRATION PROTOCOL that worked (v24):

1. **Verify before believing**: run every claimed input through
   `scripts/claude-audit-probe.ts` (ground truth via decideRoute) and
   classify each verdict REAL / STALE / WRONG. Most of the 2026-11-13 CSV
   verdicts described v19-era behavior — the review snapshot was old.
2. **Fix only the REAL ones** (keep the diff minimal, re-run the probe and
   diff before/after — every line of the diff must be an intended fix).
3. **Adapt the reviewer's harness to the real contract** (`scripts/
   pipeline-review.ts`): keep case expectations intact, map only the
   guessed contract details (import path, source names) to what exists.
4. **Keep both gates green**: `bun run scripts/gold-gate.ts` (20/20) and
   `bun run scripts/pipeline-review.ts` (30/30 + 1509-input crash test).

Fixes that landed from that review: emergencies hoisted above the model
(cascade layer 4), typo-tolerant cardiac wording ("chest pian" counts),
dyspnea/DKA/ectopic red-flags, sick-child age phrasing ("my 3 year old…"),
dyspepsia topic (spicy-food stomach ache → Gastroenterologist), dental +
mental-health advisory enrichment on model routes, cardiac advisory now
says call 108/112, and the decideRoute() consolidation itself.

## Known state / next steps (as of v30, 2026-11-13)

- **LIVE = v30** (deployed 08:19 UTC, 2026-11-13): OTP email-only delivery
  (the v28 demo-code disclosure is gone — verified live), admin SMTP Settings
  tab, tabbed login, and the self-serve disaster-recovery layers live at
  `/docs/*` + `/source-backup/latest.zip` (all verified serving). Token
  restored by the user after the wipe; `~/.embarko/credentials` is live
  again (bare line 1, chmod 600, never echoed/committed/staged).
- **OTP delivery CONFIRMED WORKING on production (2026-11-13)** — the owner
  received a code from `noreply@symptoroute.embarko.app` (direct-MX layer;
  Gmail accepts the envelope — 550 probes are just nonexistent mailboxes).
  No SMTP config needed for the demo; attaching one (Admin → Settings)
  remains optional for SPF/DKIM-grade deliverability.
- **Local tree = v33 content** — identical to live; all four backup layers
  (zip + /tmp + git + live) working end-to-end.
- **v33 clinical-routing hardening (2026-11-14, external 30-case stress
  test by a Gemini browser agent)** — all reported findings fixed, verified
  30/30 routing + 4/4 acuity on `scripts/gemini-30-repro.ts`, gold gate
  stayed 20/20:
  - red-flags.ts: NEW testicular-torsion (critical, Urologist, <6h window),
    jaundice (Gastroenterologist), neck-lump→ENT, UTI (dysuria+cloudy urine
    → Urologist), anemia pallor (GP); EXTENDED stroke rule (right/left
    arm/leg/hand/foot + sudden blurry/double vision + vision-going-dark)
    and the hypothyroid cold pattern ("cold sensitivity", "sensitive to
    cold"…).
  - symptom-rules.ts: eye words now checked BEFORE skin words in the injury
    matrix (conjunctivitis → Ophthalmologist, was Dermatologists);
    "morning/evening/watery" added to FUZZY_REAL_WORDS ("morning" was
    edit-distance-2 from "burning" — the phantom skin-issue route);
    8 new DISEASE_TOPICS: dysphagia→Gastro, sciatica→Ortho, migraine→Neuro,
    tremor/movement disorder→Neuro, claudication→Vascular, gout (big
    toe)→Rheum, inflammatory arthritis (morning stiffness)→Rheum,
    sinusitis→ENT.
  - nb-predict.ts: 16 new symptom aliases (jaundice triad, dark/pale
    stools, cloudy urine, testicular pain, dysphagia, irregular periods,
    heavy bleeding, pelvic cramps, facial/sinus pressure, hair thinning,
    brittle nails, pallor, calf pain, watery/crusty eyes) + "cold
    sensitivity" and "dry skin" mapped into existing aliases.
  - Stress-test BUG-01 (doctor image 404s) and BUG-02 (login spinner)
    re-verified on live: all 31 portraits serve 200; the doctor-login
    finally-block already resets loading and the API has no artificial
    delay (the "few seconds" was cold-start latency). Non-issues.
  - Local dev DB had been restored empty → re-seeded (49 doctors + admin).
- v29.1 hardening (this session): live-served `/docs/*` +
  `/source-backup/latest.zip`, `scripts/restore-sandbox.sh`, README.md
  rewritten as the agent entry point, git layer re-initialized source-only
  (the old .git had 461MB of tracked zips + a tracked .env — both fixed),
  `skills/` (3.3MB sandbox tooling) excluded from stages/zips (it had been
  leaking into every zip ≤ v28).
- Correction loop complete and verified end-to-end (browser + API): feedback →
  review → approve → override fires; separation of powers enforced; red-flags
  still first; rejected feedback never influences routing
- Gold gate: 20/20 pass; pipeline-review harness: 30/30 + crash test clean
- Demo data in the local db: 5 approved, 1 rejected corrections (nice audit
  trail to show faculty) — the PRODUCTION db is seeded fresh on boot and has
  no corrections until feedback accumulates there. NOTE: after any `bun
  install` / sandbox restore, re-run `bunx prisma generate` — a stale local
  client lacking the `correction` model makes /api/corrections 500 (hit and
  fixed during v24; production is immune, Embarko regenerates the client)
- Deploy state: app **claimed & permanent**; canonical
  https://symptoroute.embarko.app carries everything since v22 — verified
  live: analyze cascade (cardiac red-flag + routine model case), doctor login
  200, /api/corrections 401. Future redeploys are one command:
  `bash scripts/backup-embarko.sh` (exact name `symptoroute` + token)
- Open ideas: fold approved corrections into the next Kaggle retrain when ≥50
  accumulate; add correction analytics to the admin overview; attach a real
  email provider (admin Settings tab → SMTP, or RESEND_API_KEY +
  OTP_FROM_EMAIL) to move OTP delivery out of demo mode

## v35 (2026-11-14) — LIVE becomes the source of truth + previous/updated zips

(v34 was the first attempt this day: its 4-zip staging timed out the deploy
gateway mid-upload — local layers only, never live. v35 is the corrected,
successful deploy.)

User directives this session (binding from now on):

1. **The app `symptoroute` is CLAIMED and permanent** — nothing about that
   needs redeploying; every future deploy MUST use the user's deploy token
   (`~/.embarko/credentials`, bare line 1, chmod 600 — anonymous deploys of
   the name are refused by the platform).
2. **"Don't rely on the sandbox — rely only on the live URL."** The live
   https://symptoroute.embarko.app is the canonical source of truth:
   - version numbering: `max(local upload/, live /docs/RESTORE.md) + 1`
     (a restored sandbox with empty upload/ continues the sequence)
   - previous.zip is sourced BACK from the live build when missing locally
3. **"All changes and updates and backup of previous vs updated zip should
   be there, easily accessible to me, you, and any other AI agent"** —
   `/source-backup/` serves, token-free:
   - `latest.zip` — always the newest deploy (the UPDATED build)
   - `previous.zip` — the build that was LIVE immediately before it
     (so any agent can diff previous vs updated)
   - `MANIFEST.json` — machine-readable index (versions + byte sizes)
   Constraint learned the hard way (2026-11-14): the deploy gateway times
   out on ~33MB uploads, so the folder carries EXACTLY these 2 zips —
   deeper history stays in local `upload/` + git + /tmp layers.

v35 deploys the v33 clinical-routing hardening (see the section above) plus
these script/doc changes. The post-deploy gate now also verifies previous.zip
serves 200, not just latest.zip.

## v36 (2026-11-14) — hardcore-30 cardinal rules (second external benchmark)

A second external benchmark (Gemini, "30 hardcore multi-system presentations")
against live v35 scored 9/30 routing + 1/7 ambulance advisories. All failures
were reproduced first with `qa/benchmark-hardcore-30.ts` (live mode) and then
fixed ENTIRELY in the deterministic red-flag layer — the ML heads were not
touched (academic constraint: no external AI APIs, and retraining on 30
outlier cases would destabilize the model).

### What changed in `src/lib/red-flags.ts` (READ BEFORE EDITING THAT FILE)

- The RULES array is scanned top-to-bottom, FIRST MATCH WINS. An ordering
  contract is documented in the file header. The new critical block sits at
  the very top; new moderate specialty-pattern rules sit between the neck-lump
  rule and the jaundice rule; the palpitations rule now sits BELOW the
  Graves' rule (bulging eyes + palpitations must route Endocrinology).
- 9 new CRITICAL rules (emergency + 108/112 advisory): anaphylaxis,
  cauda equina, angle-closure glaucoma, Guillain-Barré, pulmonary embolism,
  infective endocarditis (ABOVE the night-sweats rule it must beat),
  cholangitis (Charcot triad), pancreatitis, temporal arteritis (GCA).
- 12 new MODERATE pattern rules: Graves', Lhermitte/MS, lupus, celiac/DH,
  Ménière's, Cushing's, dermatomyositis, ankylosing spondylitis (inflammatory
  back pain = night/morning stiffness IMPROVING with activity), Addison's,
  IgA vasculitis (HSP), trigeminal neuralgia.
- Combination rules encode "cue A AND cue B" as lookahead pairs
  `(?=[\s\S]*\bA\b)(?=[\s\S]*\bB\b)` — single phrases cannot express triads.
- 3 extended regexes: DKA ("fruity smelling breath", Kussmaul), ectopic
  ("on one side", shoulder-tip pain, spotting), jaundice ("yellowing OF
  skin" — the old pattern needed yellow* immediately before the body part).

### Verification harnesses (run all three before any red-flag change)

1. `bun scripts/gold-gate.ts` — 20/20 required (zero regression).
2. `bun scripts/gemini-30-repro.ts` — 30/30 + 4/4 acuity required.
3. `bun scripts/hardcore-30-local.ts` — 30/30 required (hermetic).
4. `bun scripts/hardcore-fp-probes.ts` — 19/19 clean required (benign
   presentations must NOT trigger the new criticals).
5. `bun run qa/benchmark-hardcore-30.ts [base]` — full HTTP check
   (default live; pass http://localhost:3000 for local).

v36 status: 30/30 + 7/7 ambulance local; all gates green; FP probes clean.

## v37 (2026-11-14) — DEEP LEARNING UPGRADE (MLP v4) + dead-code removal

User directive: "apply deep learning … make sure the model shouldn't
hallucinate". Faculty constraint intact: NO external AI API — training ran
locally (numpy, sklearn-free pure-numpy MLP), inference is pure TypeScript.

### What changed
- `public/mlp-v4.json` (0.99 MB) — dual-head MLP, 377→256→96→{18 spec, 3 urg},
  trained by `scripts/train-mlp-v4.py` (seed 42, float64, deterministic,
  Adam+cosine, early stop). Corpus: 40k real SympScan rows (225/230 cols
  mapped onto the 377 vocab) + 45.6k distilled presentations sampled from the
  teacher's 713 disease profiles + 10k two-disease mixtures + 8k random
  "salads". Teacher = v3 LogReg (`public/nb-model.json`), which stays THE
  model file for the display-only 713-disease head.
- `src/lib/nb-predict.ts` — lazy overlay loader with a vocabulary-hash
  assertion (sha256 of the 377 symptom list must match nb-model.json; any
  mismatch → console error + automatic v3 fallback). When live: the speciality
  head and the NEW urgency head run the MLP forward pass (binary-sparse first
  layer = row-sum over active symptoms); `model_version` field added to
  NBPrediction and to the API response (`"mlp-v4" | "logreg-v3"`).
- **ROLLBACK = delete `public/mlp-v4.json`** — verified (parity battery was
  run both ways; the loader falls back silently to v3 LogReg).

### Anti-hallucination design (the point of v37)
1. CLOSED OUTPUT SPACE — the net can only emit 18 seeded specialities and
   3 urgency levels; diseases shown are still the validated 713 LogReg set.
2. DETERMINISM — pure-function float64 forward pass, no sampling; probe P2
   asserts 5 identical runs are bit-identical.
3. CONFIDENCE-PARITY CALIBRATION — spec temperature fitted to MINIMISE MSE
   vs the teacher posterior (T=1.045), so the displayed % tracks the
   gate-validated v3 behaviour (mean |gap| 2.8 pts on test, 4.0 on salads).
   (The first attempt used NLL-vs-argmax calibration → T=0.249 sharpening →
   salads at 99.9% vs teacher 77.7% — REJECTED and replaced.)
4. RATE-MATCHED ABSTAIN GATE — τ derived so the below-gate share equals the
   teacher's own (τ=0.34 → 1.77% vs teacher 1.71% at its 0.35).
5. ONE-SIDED URGENCY GATE — the deep urgency head may only RAISE severity
   above the keyword baseline, never downplay it (abstain < 0.50 posterior).
6. CASCADE UNCHANGED — sanity guard → cardiac override → red flags →
   emergencies → corrections → MODEL → rules → fallback. Safety layers still
   outrank the deep head everywhere.

### Verification (all green)
gold 20/20 · gemini-30 30/30 + 4/4 · hardcore-30 30/30 + 7/7 ambulance
(local hermetic AND local HTTP with doctor matching) · fp-probes 19/19 ·
pipeline-review 30/30 + 1509-input crash 0 errors · NEW
`scripts/mlp-safety-probes.ts` 9/9 (overlay-live, determinism, closed set,
salad sanity, confidence parity vs teacher, nonsense, single-symptom,
calibration, agreement) · user40 7/40 (UNCHANGED = v36 parity) ·
`scripts/mlp-parity-battery.ts` (54 realistic + 60 salads, v4 vs v3 side by
side): 4/54 realistic route diffs — 3 same-destination/source-shifts, 1
FIXED a v3 artifact ("sore throat, runny nose, mild fever" was model-routed
to Ophthalmologist by v3; v4 falls to the rule layer → ENT). Salad mean
confidence 53.7 (v3: 55.0). Lint clean.

### Dead code removed (24 files, all reference-checked first)
view-stub.tsx, api/route.ts (hello-world), kaggle_train_model.py (byte-dup),
train-nb.ts (v1 trainer), splice-nb-spec-head.py, nb-model-v1/v2-backup.json
(5.7 MB), run_batch40.ts + batch40-results.json, batch2.ts, run_cases.ts,
crash_test.ts, db-check.ts, classify/generate-doctor-portraits.ts, 3 stray
artifacts, gold_symptoms_20.csv (0 refs; gate uses symptom_cases_20.csv),
qa/cleanup.ts, qa/build-report.py, tests/*.sh (platform-side tooling tests
for a nonexistent .zscripts dir). KEPT: all gate scripts, restore/boot/deploy
infra, model provenance (kaggle-train-model.py, eval-metrics.py,
model-report-v3.json, metrics-v3-full.json, nb-model-v3 archive).

### New files
scripts/train-mlp-v4.py · scripts/mlp-safety-probes.ts ·
scripts/mlp-parity-battery.ts · scripts/model-report-v4.json ·
public/mlp-v4.json

### Deploy state
DEPLOYED LIVE as **v38** (2026-11-14, deploy label v38-1794665827): user
re-provided the token (bare line 1 of ~/.embarko/credentials, chmod 600),
all gates re-verified in the fresh sandbox first (gold 20/20, hardcore
30/30 hermetic + HTTP after re-seeding the local DB, fp 19/19, safety 9/9,
gemini 30/30 + 4/4, pipeline 30/30, lint), then backup-embarko.sh ran
end-to-end: swap verified (new instance boot + chest-pian canary), live
hardcore-30 30/30 + ambulance 7/7, `model_version: mlp-v4` confirmed on the
live API, browser E2E on live (diabetes → Endocrinologist 93.8%, cardiac →
Cardiologist/Severe/Rule-match + ambulance guidance, 0 console errors).
latest.zip = v38, previous.zip = v36.

## v39–v45 (2026-11-15) — external audits round-3 + round-4: safety-rule hardening

### What happened after v38 (catch-up for any agent orienting here)
- v39: doc-only republish (live /docs freshness convention).
- v40–v41 (round-3 Gemini live bug-hunt, all fixed + deployed): severe
  preeclampsia/HELLLP/eclampsia CRITICAL rule ABOVE the stroke rule
  (pregnancy + neuro/visual/organ signs → Gynecologist; negation-guarded);
  febrile-infant CRITICAL rule (≤2mo + any fever, or child + fever + danger
  signs → Pediatricians, ambulance advisory); pregnancy BP screening
  moderate rule; doctor-card badge "Booking closed" → "Closed now"; static
  /privacy /terms /refund-policy + footer Legal links (Razorpay
  merchant-activation compliance). New gate scripts/round3-probes.ts 17/17.
- v42: deployed the round-3 build (canary2 = preeclampsia → Gynecologist).
- v43–v44 (round-4 Gemini live bug-hunt, fixed locally, deploy token-blocked
  until the user re-provided it): see below. v45 = the round-4 deploy.

### Round-4 fixes (LIVE as v45, 2026-11-15, label v45-1794741500)
- Bug A (most severe failure ever reported): "I am hearing voices telling me
  to hurt myself" → ENT/mild, no banner. ROOT CAUSE: no crisis wording in
  any rule or emergency keyword; the MLP speciality head keyed on "hearing".
  FIX: MENTAL-HEALTH CRISIS rule at the ABSOLUTE TOP of red-flags.ts
  (suicid*, intent-cued hurt/harm/kill myself-himself-herself, end my life,
  want to die, better off dead, hearing voices, hallucinat*, seeing things
  others can't see) → General physician CRITICAL; advisory carries Tele-MANAS
  14416 / 1800-891-4416 + KIRAN 1800-599-0019. emergency.ts banner lists
  them too; symptom-rules.ts EMERGENCIES broadened as a defensive 2nd layer.
- Round-4 UI gap found during the fix: advisory_note was NEVER rendered.
  Now: "Guidance for this result" box in symptom-checker-view.tsx +
  AdvisoryText linkifying whitelisted emergency numbers as tel: links.
- Bug B: "fractured tooth" → Orthopedics. FIX: DENTAL TRAUMA INTERCEPTION
  rule above every ortho/fracture path → GP moderate, knocked-out-tooth
  30–60-min reimplantation first aid, honest no-dentists note.
- Bug C: /all-doctors direct URL 404 → real route src/app/all-doctors/page.tsx
  boots the doctors view then router.replace("/") to the SPA shell.
- New gate scripts/round4-probes.ts 21/21 (9 crisis + 5 dental + 7
  negatives). All other gates re-verified green at build time.
- backup-embarko.sh swap verification now runs FOUR canaries: chest-pian →
  Cardiologist, preeclampsia → Gynecologist, self-harm → crisis rule,
  fractured-tooth → dental rule. latest.zip = v45, previous.zip = v42.

### Operational lessons (this era)
- The sandbox reaps detached background processes between tool calls — run
  backup-embarko.sh in the FOREGROUND (10-min tool timeout is enough; the
  45s-poll swap loop finishes well within it).
- ~/.embarko/credentials keeps getting wiped by sandbox resets (never backed
  up by design). The script's contract: it saves local layers, then stops
  before deploying; restore the bare token to line 1 and re-run — the next
  version number continues from max(local, LIVE /docs/RESTORE.md).

## v47/v48 (2026-11-16) — full-roster seeding: 82 doctors, 20 specialities, every-day shifts

- Psychiatrist + Dentist are now SEEDED specialities (4 doctors each). The
  crisis rule and dental rules route to them (was: GP stopgap + an honest
  "no dentists on this platform" dead-end). Two NEW moderate rules at the
  absolute bottom of red-flags catch the non-emergency versions: toothache/
  cavity/gum disease → Dentist, depression/anxiety/panic → Psychiatrist.
  Ordering invariant: every physical emergency above them wins first
  (chest+anxious→Cardiologist; hypoglycemia+anxious→Endocrinologist).
- Shift matrix in the seed (round-robin per speciality): 09–13 Mon–Sat /
  12–16 / 15–19 / 18–22 daily / 10–20 for 5th+ — every speciality open
  every day incl. Sunday 12:00–22:00. The OLD seed was Mon–Sat 10–19 for
  everyone → Sundays showed 100% "Closed now" (live observation that
  motivated the matrix). Booking slot grid widened to 08:00–21:00 hourly.
- Speciality-string lists live in SIX places (analyze route KNOWN +
  aliases, corrections CORRECTABLE_SPECIALITIES, corrections-review mirror,
  admin doctors API, checker feedback options, and the seed itself) —
  update all of them together when adding a speciality. Home grid and
  doctors filter are data-driven (nothing to do).
- New gate scripts/round5-probes.ts: the FIRST gate that asserts the FULL
  decideRoute cascade (source layer + speciality + severity + disease),
  not just matchRedFlag — use it as the template for pipeline-level
  regressions.
- Portraits: 14 new (doc32–45), VLM-gender-verified. The vision API rate
  limits hard (429) — pace verification calls ≥15s apart or batch via the
  SDK with backoff.

## v50 (2026-11-17) — external audit round-6: eight emergency interceptions

Gemini's round-6 live audit (8 lethal scenarios: snake bite, paracetamol
overdose, boiling-oil burns, exertional heat stroke, toddler button battery,
retinal detachment, hypertensive crisis, stray-dog rabies exposure) — every
one had been absorbed into a routine speciality topic. All 8 now have
dedicated CRITICAL red-flag rules with first-aid advisories, positioned:
animal-bite at slot 2 (above dental trauma, below crisis, with an
anaphylaxis-negative lookahead), the other six in a block after the
febrile-infant rule (below every cardinal emergency + pregnancy/paediatric
criticals, above the stroke rule), and the two BP rules BELOW the stroke
rule (focal-neuro wording keeps the stroke pathway) with pregnancy-negative
lookaheads (obstetrics keeps pregnant readings). FP guards are the whole
game: noun-form burn words only ("burning" gerunds belong to UTI/GERD/
shingles), 2-digit pill counts (10+, never "2 pills"), food-poisoning
lookbehind + poison-ivy lookahead, mammal-only bite list (no insects),
dangerous-object-only swallow list (fish bone stays ENT), sudden/new+
sign requirement for floaters, both-number BP thresholds. Tel-link
whitelist widened to 1800-xxx-xxx so NPIC 1800-116-117 is tappable.
scripts/round6-probes.ts 52/52 is the gate (full decideRoute, positives +
FP negatives + cross-ordering pins for rounds 3/4/5). Canaries now 7
(snake-bite label + button-battery→Pediatricians added). Two bonus fixes
shipped in the same pass: the old EMERGENCIES bare "poisoning" substring
was catching "food poisoning" as a poison-centre emergency (now explicit
phrasings only), and the stroke rule's word-order gap ("right arm is weak
and speech is slurred" previously missed) is closed with side-first
weakness + speech-is-slurred variants. Deploy v50 pending the user's
Embarko token (sandbox reset wiped ~/.embarko/credentials — third time;
when this recurs, just ask, don't re-derive).
