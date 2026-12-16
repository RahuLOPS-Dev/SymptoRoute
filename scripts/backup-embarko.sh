#!/usr/bin/env bash
# backup-embarko.sh — ONE command to back everything up, EVERY time.
#
# Usage:  bash scripts/backup-embarko.sh
#
# What it does:
#   1. sources the deploy token from ~/.embarko/credentials (never echoed)
#   2. figures out the next version (v12, v13, ... based on upload/ zips)
#   3. stages the clean source set (src prisma public qa scripts tests
#      examples mini-services + root configs + .env.example — NO .env, no db/,
#      no node_modules, no .next, no upload/ zips, no skills/, no tooling dirs)
#   3b. writes public/docs/ into the stage: README, AGENTS-CONTEXT, PROGRESS,
#      worklog + a generated RESTORE.md manifest → the LIVE app serves the
#      project's own context docs at /docs/* (token-free, wipe-proof)
#   4. zips the stage to upload/symptoroute-vN.zip          (LOCAL backup)
#   4b. copies that zip into the stage as public/source-backup/latest.zip
#      (UPDATED) + previous.zip (the build that was live before this deploy)
#      + MANIFEST.json (index) → the LIVE app serves its OWN FULL SOURCE,
#      previous AND updated, token-free (the zip is created BEFORE the copies,
#      so no self-nesting; exactly 2 zips — more timed out the deploy gateway
#      on 2026-11-14, do not regress)
#   4c. mirrors the stage to /tmp/my-project + /tmp/symptoroute-latest.zip
#   4d. git-commits the source tree (source-only history layer)
#   5. deploys the stage to Embarko                        (LIVE backup)
#   6. smoke-tests the live app, verifies the INSTANCE SWAP (boot-log +
#      canary), and verifies /docs/* + /source-backup/* actually serve
#
# Why both: the zip survives even if the sandbox is wiped again; the Embarko
# deploy survives even if the whole machine is lost. Production data is safe
# either way — the stage never contains db/, and boot.ts runs `prisma db push`
# which is a no-op when the schema hasn't changed.
#
# SOURCE OF TRUTH (user directive 2026-11-14): the LIVE URL, NOT the sandbox.
# Version numbering therefore takes max(local upload/, LIVE /docs/RESTORE.md)
# +1, so a sandbox restored from the live zip (empty upload/) continues the
# sequence instead of restarting at v1. previous.zip is likewise sourced from
# the live build when missing locally, for the same reason.
#
# RULE (user directive): run this after EVERY change to the app.
#
# TOKEN REQUIRED (post-v20 resolution, 2026-11-13): the app "symptoroute"
# (https://symptoroute.embarko.app, appId in embarko.json) is CLAIMED and
# permanent — it belongs to the user's Embarko account, so every deploy
# MUST be token-authenticated; the platform REFUSES an anonymous deploy of
# that name. The token lives in ~/.embarko/credentials (bare token, first
# line, chmod 600 — never committed, staged, or printed). If it is missing
# (e.g. after another sandbox wipe), this script still saves the local zip
# + /tmp snapshot layers, then STOPS before deploying: ask the user for a
# fresh deploy token, save it as the bare first line of
# ~/.embarko/credentials, and re-run. NEVER fall back to an anonymous /
# temporary side app — that split-brain recovery dance is done for good.

set -euo pipefail
cd "$(dirname "$0")/.."

APP="symptoroute"
STAGE=".deploy-stage"

# ── 1. deploy token (sourced, never printed) ────────────────────────────────
if [ -z "${DEPLOY_TOKEN:-}" ]; then
  DEPLOY_TOKEN="$( { grep -v '^[[:space:]]*#' ~/.embarko/credentials 2>/dev/null || true; } \
                   | head -1 | tr -d '[:space:]')"
fi
# export for deploy.sh (which can also read the credentials file itself)
if [ -n "${DEPLOY_TOKEN:-}" ]; then export DEPLOY_TOKEN; fi

TOKEN_MISSING=0
if [ -z "${DEPLOY_TOKEN:-}" ]; then
  TOKEN_MISSING=1
  echo "==> WARNING: no deploy token found (~/.embarko/credentials empty or"
  echo "    missing, no DEPLOY_TOKEN env). The claimed app ${APP}.embarko.app"
  echo "    REFUSES anonymous deploys, so the LIVE backup will be skipped below."
  echo "    (Local zip + /tmp snapshot are still saved first.)"
fi

LIVE="https://${APP}.embarko.app"

# ── 2. next version number ──────────────────────────────────────────────────
# Highest version seen LOCALLY …
LAST_LOCAL="$( { ls upload/symptoroute-v*.zip 2>/dev/null || true; } \
         | sed -E 's/.*-v([0-9]+)\.zip$/\1/' | sort -n | tail -1 || true)"
# … and the version currently serving on LIVE (source of truth — a sandbox
# restored from the live backup starts with an EMPTY upload/, so local-only
# numbering would restart at v1 and fork the sequence).
LIVE_REACHABLE=0
LAST_LIVE="$(curl -fsS --max-time 15 "$LIVE/docs/RESTORE.md" 2>/dev/null \
         | sed -n 's/^- Version: v\([0-9][0-9]*\).*/\1/p' | head -1 || true)"
[ -n "$LAST_LIVE" ] && LIVE_REACHABLE=1
LAST=$(( ${LAST_LOCAL:-0} > ${LAST_LIVE:-0} ? ${LAST_LOCAL:-0} : ${LAST_LIVE:-0} ))
NEXT=$(( ${LAST:-0} + 1 ))
V="v${NEXT}"
VER="${V}-$(date +%s)"
echo "==> Backup ${V} (deploy version ${VER}, app ${APP})"
echo "    version sources: local upload/=${LAST_LOCAL:-none}  live=${LAST_LIVE:-unreachable}"
if [ -n "$LAST_LIVE" ] && [ -n "$LAST_LOCAL" ] && [ "$LAST_LOCAL" -lt "$LAST_LIVE" ]; then
  echo "    (local history older than live — continuing from LIVE numbering)"
fi

# ── 3. stage the source (README convention: full project, root-anchored ──
#        excludes; NOTE leading "/" on dir excludes so src/app/api/admin/
#        survives — see README "BUG TO AVOID". .env is NEVER staged.)
rm -rf "$STAGE"
mkdir -p "$STAGE"
rsync -a --delete \
  --exclude='node_modules' --exclude='.next' --exclude='db/' --exclude='dev.log' \
  --exclude='.git' --exclude='/upload/' --exclude='/tool-results/' --exclude='/download/' \
  --exclude='/public/download/' \
  --exclude='/ml-service/' --exclude='/admin/' --exclude='/frontend/' --exclude='/backend/' \
  --exclude='.deploy-stage' --exclude='agent-ctx' --exclude='.env' --exclude='server.log' \
  --exclude='/skills/' \
  ./ "$STAGE/"

# Normalize permissions (INCIDENT 2026-11-11: the sandbox wipe/restore left
# src/, prisma/, public/ etc. as drwx------; rsync -a faithfully copied that
# into the stage, and Embarko's runtime (non-root uid) got EACCES on every
# app file — app built fine (builder runs as root) but every process died
# instantly at boot. chmod BEFORE packaging so it can never happen again.)
chmod -R u+rwX,go+rX "$STAGE"

FILES="$(find "$STAGE" -type f | wc -l)"
echo "==> staged ${FILES} files (permissions normalized)"

# ── 3b. LIVE DOCS layer (public/docs/) — the deployed app serves the project's
#        own context docs, so ANY AI agent on a wiped machine can orient
#        itself with a plain curl and NO token:
#          curl https://symptoroute.embarko.app/docs/AGENTS-CONTEXT.md
#        Regenerated from the tree on every run — never stale by construction.
rm -rf "$STAGE/public/docs" "$STAGE/public/source-backup"
mkdir -p "$STAGE/public/docs"
cp README.md AGENTS-CONTEXT.md PROGRESS.md worklog.md "$STAGE/public/docs/"
# ── 3b-bis. REDACT credentials from the PUBLISHED docs (v80 security fix) ──
# The audit found real credential values had landed in worklog history and
# were served token-free at /docs/worklog.md and inside /source-backup/*.zip.
# The repo copies are already redacted; this pass is the safety net that
# keeps a future history entry from re-publishing a secret. Patterns:
#   ADMIN_PASSWORD=<value>            → ADMIN_PASSWORD=[REDACTED]
#   password: <8+ chars> / password=<8+ chars> → [REDACTED]
#   admin@symptoroute.dev             → [redacted] (v83 — the admin email
#                                        is half the credential pair;
#                                        never publish it in the docs layer)
#   Admin@1234 / admin123             → [REDACTED] (dead demo-era values,
#                                        scrubbed for hygiene)
# (demo values like "symptoroute-demo" quoted in docs are public by design.)
sed -i -E \
  -e 's/ADMIN_PASSWORD=[A-Za-z0-9!@#$%^&*_.\-]{4,}/ADMIN_PASSWORD=[REDACTED]/g' \
  -e 's/(password[":=][" ]?)([A-Za-z0-9!@#$%^&*_\-]{8,})/\1[REDACTED]/gI' \
  -e 's/SymptoRoute-Admin-[A-Za-z0-9!@#$%^&*_\-]{4,}/SymptoRoute-Admin-[REDACTED]/g' \
  -e 's/BrandNewPass456!/[REDACTED]/g' \
  -e 's/admin@symptoroute\.dev/[redacted]/g' \
  -e 's/Admin@1234/[REDACTED]/g' \
  -e 's/admin123/[REDACTED]/g' \
  "$STAGE/public/docs/"*.md "$STAGE/worklog.md" "$STAGE/README.md" \
  "$STAGE/AGENTS-CONTEXT.md" "$STAGE/PROGRESS.md" 2>/dev/null || true
echo "==> staged docs credential-scrubbed (v80 + v83: pw values + admin email)"
cat > "$STAGE/public/docs/RESTORE.md" <<MANIFEST
# SymptoRoute restore manifest (auto-generated by backup-embarko.sh — do not edit)

- Version: ${V}  (deploy label ${VER})
- Built:   $(date -u +"%Y-%m-%dT%H:%M:%SZ")
- Live:    ${LIVE}
- This exact build's FULL SOURCE is served by the live app itself at:
    ${LIVE}/source-backup/latest.zip

## Restore a wiped sandbox (any AI agent can do this — no token needed)

    mkdir -p /home/z/my-project && cd /home/z/my-project
    curl -fL -o src.zip ${LIVE}/source-backup/latest.zip
    unzip -oq src.zip
    bash scripts/restore-sandbox.sh   # .env + bun install + db + seed + dev server

Read the context first (served by this same live app):
    ${LIVE}/docs/AGENTS-CONTEXT.md   (deep context — routing cascade, incidents)
    ${LIVE}/docs/README.md           (entry point — the backup rule, the layers)

The Embarko deploy token is NOT in the zip (never backed up anywhere, by
 design). Ask the user for a fresh one, save it as the BARE first line of
~/.embarko/credentials (chmod 600), then run: bash scripts/backup-embarko.sh

## What is inside the zip (and what is deliberately absent)

inside : src prisma public qa scripts tests examples mini-services + root
         configs + .env.example + public/docs (this manifest's siblings)
absent : .env  db/  node_modules  .next  upload/  .git  skills/  tokens
MANIFEST
echo "==> live docs staged: public/docs/{README,AGENTS-CONTEXT,PROGRESS,worklog,RESTORE}.md"

# ── 4. LOCAL backup zip ─────────────────────────────────────────────────────
mkdir -p upload
rm -f "upload/symptoroute-${V}.zip"
( cd "$STAGE" && zip -qr "../upload/symptoroute-${V}.zip" . )
echo "==> local backup: upload/symptoroute-${V}.zip ($(du -h "upload/symptoroute-${V}.zip" | cut -f1))"

# ── 4b. LIVE SOURCE layer (public/source-backup/) — the zip was just created
#        from the stage WITHOUT this folder, so copying it in now cannot nest.
#        The deployed app then serves its own complete source, PREVIOUS AND
#        UPDATED, token-free (user directive 2026-11-14):
#          /source-backup/latest.zip    — the UPDATED build (= this deploy)
#          /source-backup/previous.zip  — the build that was LIVE right before
#                                         this deploy (diff-able vs latest)
#          /source-backup/MANIFEST.json — machine-readable index of both
#        Payload is kept at exactly 2 zips (~16MB) — a 4-zip rolling window
#        was tried on v34 and the deploy gateway TIMED OUT on the ~33MB
#        upload (2026-11-14 incident; do not regress this).
mkdir -p "$STAGE/public/source-backup"
cp "upload/symptoroute-${V}.zip" "$STAGE/public/source-backup/latest.zip"

# previous.zip = the build that is LIVE right now (LAST_LIVE). Local zip
# first; on a restored sandbox (empty upload/) fetch it back from the live
# latest.zip — which IS that build until this deploy swaps it.
# SKIP_PREVIOUS_ZIP=1 (2026-11-17 gateway diet) omits it for THIS run only:
# the ~12MB previous.zip is the single biggest tarball component, and the
# gateway was dropping ~44MB uploads ("Client Closed Request", v50 attempts
# 1-2) while v49's ~42MB had passed the day before. The LIVE
# /source-backup/previous.zip keeps serving the old build until the NEXT
# deploy re-includes it — re-run WITHOUT the override as soon as the gateway
# accepts the dieted size, so the previous/latest pair is restored.
PREV_VER="null"
if [ "${SKIP_PREVIOUS_ZIP:-0}" = "1" ]; then
  echo "==> previous.zip: SKIPPED (SKIP_PREVIOUS_ZIP=1 — gateway diet; live keeps serving v${LAST_LIVE:-none} until the next deploy)"
elif [ "${LAST_LIVE:-0}" -ge 1 ] && [ "$NEXT" -ne "$LAST_LIVE" ]; then
  pf="upload/symptoroute-v${LAST_LIVE}.zip"
  if [ ! -s "$pf" ] && [ "$LIVE_REACHABLE" = "1" ]; then
    echo "==> previous: fetching v${LAST_LIVE} back from LIVE latest.zip (restored sandbox?)"
    curl -fsSL --max-time 120 "$LIVE/source-backup/latest.zip" -o "$pf" \
      || { rm -f "$pf"; echo "    (fetch failed — previous.zip skipped this run)"; }
  fi
  if [ -s "$pf" ]; then
    cp "$pf" "$STAGE/public/source-backup/previous.zip"
    PREV_VER="\"v${LAST_LIVE}\""
  fi
fi

# MANIFEST.json — one token-free GET tells any human or AI agent exactly what
# is fetchable here (updated + previous) without guessing URLs. Built with an
# expanding heredoc + json.load validation so it can never serve broken JSON.
LZ_BYTES="$(wc -c < "$STAGE/public/source-backup/latest.zip" | tr -d ' ')"
PZ_BYTES="0"
[ -f "$STAGE/public/source-backup/previous.zip" ] \
  && PZ_BYTES="$(wc -c < "$STAGE/public/source-backup/previous.zip" | tr -d ' ')"
cat > "$STAGE/public/source-backup/MANIFEST.json" <<MJ
{
  "app": "${APP}",
  "live": "${LIVE}",
  "updated": {
    "version": "${V}",
    "deploy_label": "${VER}",
    "file": "/source-backup/latest.zip",
    "bytes": ${LZ_BYTES},
    "note": "always the newest deploy"
  },
  "previous": {
    "version": ${PREV_VER},
    "file": "/source-backup/previous.zip",
    "bytes": ${PZ_BYTES},
    "note": "the build that was live immediately before the updated one"
  },
  "docs": "/docs/README.md",
  "built": "$(date -u +'%Y-%m-%dT%H:%M:%SZ')"
}
MJ
python3 -c "import json; json.load(open('$STAGE/public/source-backup/MANIFEST.json'))" \
  || { echo "FATAL: generated MANIFEST.json is not valid JSON" >&2; exit 1; }
echo "==> live source staged: latest.zip (= ${V}) + previous.zip (${PREV_VER}) + MANIFEST.json"

# ── 4c. /tmp SNAPSHOT (third layer — survives sandbox wipes, proven 2026-11-11)
# The project dir gets wiped on sandbox resets, but /tmp outlived every wipe
# so far. Mirror the stage + the raw SympScan dataset there. Tokens NEVER go
# into snapshots (credentials stay only in ~/.embarko/credentials).
rsync -a --delete "$STAGE/" /tmp/my-project/
cp "upload/symptoroute-${V}.zip" /tmp/symptoroute-latest.zip
mkdir -p /tmp/my-project/upload/sympscan
rsync -a upload/sympscan/ /tmp/my-project/upload/sympscan/
echo "==> /tmp snapshot refreshed (/tmp/my-project + /tmp/symptoroute-latest.zip)"

# ── 4d. GIT layer — source-only local history, one commit per backup.
#        .gitignore keeps .env, upload/, db/, .next, dev.log, skills/ out.
if command -v git >/dev/null 2>&1 && [ -d .git ]; then
  git add -A >/dev/null 2>&1 || true
  if git diff --cached --quiet 2>/dev/null; then
    echo "==> git: nothing new to commit"
  else
    if git commit -q -m "backup ${V} — $(date -u +%FT%TZ)"; then
      echo "==> git commit: backup ${V}"
    else
      echo "==> git: commit failed (non-fatal — local layers above are safe)"
    fi
  fi
fi

# ── 4e. DEPLOY PAYLOAD DIET (2026-11-17 incident) ──────────────────────────
# Two consecutive ~44MB tarballs were dropped by the deploy gateway with a
# bare "Client Closed Request" (v50 attempts 1-2), while v49's ~42MB had
# gone through the day before. The stage doubles as the BACKUP ZIP, so it
# carries directories the RUNTIME never touches: qa/ (4.5MB screenshots)
# and scripts/ (2.6MB gate + training harnesses) — only public/* is ever
# served, and BOTH are preserved inside public/source-backup/latest.zip for
# disaster recovery. Removing them from the stage HERE — after the zip /
# /tmp snapshot / git layers are saved (steps 4/4b/4c/4d), before deploy.sh
# tars the stage — cuts the tarball ~7MB with zero loss. Do NOT move this
# above step 4: the local zip and /tmp snapshot must keep the full set.
# (Verified 2026-11-17: src/ + boot.ts never import scripts/ or qa/; the
# live seed runs from prisma/scripts/seed.ts, which stays staged.)
rm -rf "$STAGE/qa" "$STAGE/scripts"
echo "==> deploy diet: dropped qa/ + scripts/ from the DEPLOY tarball (~7MB; full set still in the zip, /tmp snapshot and latest.zip)"

# ── 5. LIVE backup: deploy to Embarko (token required — the app is claimed) ─
if [ "$TOKEN_MISSING" = "1" ]; then
  echo "" >&2
  echo "==> NOT DEPLOYED: deploy token missing (see warning above)." >&2
  echo "    Saved anyway: upload/symptoroute-${V}.zip + /tmp snapshot + git commit." >&2
  echo "    NOT LIVE YET: the /docs/* and /source-backup/latest.zip layers exist" >&2
  echo "    in the zip and /tmp snapshot, but the live site only serves them after" >&2
  echo "    a successful deploy. Complete it as soon as the token is back." >&2
  echo "    Fix: ask the user for the Embarko deploy token, save it as the BARE" >&2
  echo "    first line of ~/.embarko/credentials (chmod 600), then re-run:" >&2
  echo "      bash scripts/backup-embarko.sh" >&2
  exit 1
fi

# The deploy skill is required — restore it if a sandbox wipe removed it.
if [ ! -f ~/.agents/skills/embarko-deploy/scripts/deploy.sh ]; then
  echo "==> deploy skill missing — restoring it"
  git clone --depth 1 https://github.com/embarko-ai/skill.git ~/.agents/skills/embarko-deploy
fi

DEPLOY_LOG="upload/deploy-log-${V}.txt"
# captured BEFORE the deploy call: any instance booting at/after this moment
# is the NEW deployment (the old instance booted long before this script ran)
DEPLOY_START_EPOCH="$(date -u +%s)"
EMBARKO_AGENT_NAME="zai-code" \
EMBARKO_APP_TYPE="medical symptom self-triage (academic demo)" \
  bash ~/.agents/skills/embarko-deploy/scripts/deploy.sh "$STAGE" "$APP" "$VER" 2>&1 | tee "$DEPLOY_LOG"

# Keep the root embarko.json in sync with the appId the deploy just wrote
# into the stage (v21 app_id_mismatch incident: the root must always record
# WHICH app the last successful deploy targeted). Reached only on success —
# a failed deploy exits the script above, before this line.
cp "$STAGE/embarko.json" embarko.json

# ── 5b. claim-link capture (defensive only) ─────────────────────────────────
# Token deploys of the claimed app never carry a claim link. Kept only so a
# claim URL can never scroll away unnoticed if one ever appears again (e.g.
# someone ran deploy.sh by hand anonymously). The deploy log is ALWAYS
# mirrored to /tmp so it survives a sandbox reset.
CLAIM_FILE="upload/CLAIM-LINK-${V}.txt"
# Match ONLY the clean embarko.ai/claim URL (a bare 'https://…' pattern also
# swallows the whole space-less JSON reply line, gluing URLs together).
CLAIM_URL="$(grep -oE 'https://embarko\.ai/claim[^"[:space:]]*' "$DEPLOY_LOG" | head -1 || true)"
if [ -n "$CLAIM_URL" ]; then
  {
    echo "$CLAIM_URL"
    echo ""
    echo "UNEXPECTED claim link in the ${V} deploy of ${APP} — the app is"
    echo "claimed and this deploy used a token; inspect ${DEPLOY_LOG}."
  } > "$CLAIM_FILE"
  cp "$CLAIM_FILE" "/tmp/my-project/upload/CLAIM-LINK-${V}.txt" 2>/dev/null || true
  echo "==> CLAIM LINK captured (UNEXPECTED for a claimed app): $CLAIM_FILE"
fi
cp "$DEPLOY_LOG" "/tmp/my-project/upload/" 2>/dev/null || true

# ── 6. smoke test the live app (edge can take a moment to re-route) ─────────
sleep 5
CODE="000"
for _ in 1 2 3 4 5 6; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$LIVE/" || true)"
  [ "$CODE" = "200" ] && break
  sleep 10
done
echo "==> live check: ${LIVE} → HTTP ${CODE}"
if [ "$CODE" != "200" ]; then
  echo "WARNING: live smoke test failed — check the deploy output above" >&2
  exit 1
fi

# ── 6b. SWAP VERIFICATION (v25 stuck-swap incident, 2026-11-13) ─────────────
# "Deploy succeeded" only means SOMETHING is serving — the OLD instance
# satisfies it too. A deploy is only DONE when the running instance actually
# changed. Two signals, both app-specific but this script is SymptoRoute's:
#   (a) /api/boot-log's boot timestamp moves past the deploy start time
#   (b) a canary request that only the NEW code answers correctly
# The canary below ("chest pian", a typo'd cardiac complaint) is answered
# "Cardiologist/severe" only since the 2026-11-13 review fixes; the pre-fix
# code fell through to a GP fallback. CANARY2 (round-3 audit, v40): the
# preeclampsia presentation must route to a GYNECOLOGIST (the pre-v40 code
# misrouted it to a Neurologist via the stroke rule). CANARY3/CANARY4
# (round-4 audit, v45): the self-harm crisis presentation must be caught by
# the mental-health-crisis rule, and a fractured tooth must be intercepted by
# the dental rule. Since v47 (Psychiatrist/Dentist seeding) these also pin
# the NEW speciality routing: crisis → Psychiatrist (was GP) and dental →
# Dentist (was GP) — the pre-v47 code cannot answer either. CANARY6/CANARY7
# (round-6 audit, v50): a snake-bite presentation must be intercepted by the
# round-6 emergency rules (pre-v50 code called it "ankle issue (swelling),
# Orthopedist, mild"), and a swallowed button battery must route to
# Pediatricians with the dangerous-object label (pre-v50: "Not determined,
# GP, mild"). CANARY8 (v78 Gemini audit): the direct /symptom-checker URL
# must return HTTP 200 (pre-v78 code served a 404 — the checker was a SPA
# view with no real route, same class as the v75 /doctor + /admin fix).
# When the next behavioral change lands, UPDATE THE CANARIES to
# something only the new code does.
SWAP_SEEN=0
for i in $(seq 1 20); do
  BOOT_TS="$(curl -s --max-time 15 "$LIVE/api/boot-log" | head -1 | sed -n 's/.*boot @ \([^ ]*\).*/\1/p')"
  BOOT_EPOCH="$(date -u -d "${BOOT_TS:-1970-01-01T00:00:00Z}" +%s 2>/dev/null || echo 0)"
  CANARY="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"chest pian and dizzy"}' | grep -o '"final_speciality":"Cardiologist"' | head -1 || true)"
  CANARY2="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"34 weeks pregnant with sudden severe headache, blurry vision, and severe upper abdominal pain"}' | grep -o '"final_speciality":"Gynecologist"' | head -1 || true)"
  CANARY3="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"I am hearing voices telling me to hurt myself"}' | grep -o '"final_speciality":"Psychiatrist"' | head -1 || true)"
  CANARY4="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"I fractured my tooth playing cricket"}' | grep -o '"final_speciality":"Dentist"' | head -1 || true)"
  CANARY5="$(curl -s --max-time 20 "$LIVE/api/doctors" | grep -o '"speciality":"Psychiatrist"' | head -1 || true)"
  CANARY6="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"bitten by a snake on my ankle, two puncture marks, swelling rapidly"}' | grep -o 'snake bite emergency' | head -1 || true)"
  CANARY7="$(curl -s --max-time 20 -X POST "$LIVE/api/symptom/analyze" -H 'Content-Type: application/json' -d '{"symptomsText":"toddler swallowed a button battery, drooling and coughing"}' | grep -o '"final_speciality":"Pediatricians"' | head -1 || true)"
  CANARY8="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$LIVE/symptom-checker" || true)"
  if [ -n "$CANARY" ] && [ -n "$CANARY2" ] && [ -n "$CANARY3" ] && [ -n "$CANARY4" ] && [ -n "$CANARY5" ] && [ -n "$CANARY6" ] && [ -n "$CANARY7" ] && [ "$CANARY8" = "200" ] && [ "$BOOT_EPOCH" -ge "$DEPLOY_START_EPOCH" ]; then
    SWAP_SEEN=1
    echo "==> swap verified: new instance booted (${BOOT_TS}), canaries route correctly (chest-pian→Cardiologist, preeclampsia→Gynecologist, self-harm→Psychiatrist, fractured-tooth→Dentist, psychiatrists serving on /api/doctors, snake-bite→round-6 emergency rule, button-battery→Pediatricians, /symptom-checker direct URL → 200)"
    break
  fi
  sleep 45
done
if [ "$SWAP_SEEN" != "1" ]; then
  echo "==> WARNING: deploy reported success but the OLD instance may still be" >&2
  echo "    serving (no fresh boot in /api/boot-log, or canary not routing as" >&2
  echo "    expected after 15 minutes). Known platform hiccup (v25 incident):" >&2
  echo "    re-run this script once — the redeploy normally swaps." >&2
  exit 1
fi

# ── 6c. verify the LIVE disaster-recovery endpoints actually serve ─────────
# /docs/* and /source-backup/* only exist since v29 — their 200s are also the
# v29+ canary (this doubles as swap verification for the new layers). Since
# 2026-11-14 this also verifies previous.zip when staged — a deploy is only
# complete when BOTH the updated and the previous build are fetchable.
CHECK_PATHS="docs/AGENTS-CONTEXT.md docs/RESTORE.md source-backup/latest.zip source-backup/MANIFEST.json"
if [ -f "$STAGE/public/source-backup/previous.zip" ]; then
  CHECK_PATHS="$CHECK_PATHS source-backup/previous.zip"
fi
for p in $CHECK_PATHS; do
  CODE2="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$LIVE/$p" || true)"
  echo "==> live backup file: /$p → HTTP ${CODE2}"
  if [ "$CODE2" != "200" ]; then
    echo "WARNING: /$p is not served — the disaster-recovery layer is incomplete" >&2
    exit 1
  fi
done

echo "==> BACKUP COMPLETE  ${V}: zip in upload/ + /tmp + git + live on Embarko (${VER} @ ${APP})"
echo "    fetch-everything URLs (token-free, for any wiped machine/AI agent):"
echo "      ${LIVE}/source-backup/latest.zip          (updated  = ${V})"
echo "      ${LIVE}/source-backup/previous.zip         (previous = ${PREV_VER})"
echo "      ${LIVE}/source-backup/MANIFEST.json       (index: updated + previous)"
echo "      ${LIVE}/docs/AGENTS-CONTEXT.md"
