#!/usr/bin/env bash
# restore-sandbox.sh — ONE command to rebuild the dev sandbox after a wipe.
#
# Usage:  bash scripts/restore-sandbox.sh
#         (safe on a healthy sandbox too — everything is idempotent)
#
# Source priority (first one that exists wins):
#   1. newest upload/symptoroute-v*.zip   (local zips — survived every wipe so far)
#   2. /tmp/my-project                    (stage mirror — survived most wipes)
#   3. LIVE https://symptoroute.embarko.app/source-backup/latest.zip
#      (the live app serves its own source — always current, no token needed)
#
# What it does after restoring the source:
#   - recreates .env from .env.example IF MISSING (never clobbers an existing
#     one) with a fresh DOCTOR_SESSION_SECRET
#   - bun install (postinstall runs prisma generate)
#   - prisma db push + idempotent seed (upserts — never wipes booked slots)
#   - re-clones the Embarko deploy skill if missing
#   - starts the dev server (scripts/start-dev.sh — survives tool teardown)
#   - verifies http://localhost:3000 responds
#
# NOT recoverable by design: the Embarko deploy token. After a wipe ask the
# user for a fresh one, save it as the BARE first line of
# ~/.embarko/credentials (chmod 600), then run bash scripts/backup-embarko.sh
# to complete the LIVE backup layer. Never echo/commit/stage/log the token.

set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
LIVE="https://symptoroute.embarko.app"

echo "==> restore-sandbox: project root ${ROOT}"

# ── 1. find a source ────────────────────────────────────────────────────────
SRC=""
NEWEST_ZIP=""
NEWEST_ZIP="$( { ls upload/symptoroute-v*.zip 2>/dev/null || true; } \
              | sed -E 's/.*-v([0-9]+)\.zip$/\1 \0/' | sort -n | tail -1 | cut -d' ' -f2- || true)"

if [ -n "$NEWEST_ZIP" ]; then
  SRC="zip:${NEWEST_ZIP}"
elif [ -d /tmp/my-project/src ]; then
  SRC="tmp:/tmp/my-project"
elif curl -fsSL --max-time 60 -o /tmp/restore-live.zip "$LIVE/source-backup/latest.zip" \
     && [ "$(stat -c%s /tmp/restore-live.zip 2>/dev/null || echo 0)" -gt 1000000 ]; then
  SRC="live:$LIVE/source-backup/latest.zip"
  NEWEST_ZIP="/tmp/restore-live.zip"
else
  echo "ERROR: no restore source found." >&2
  echo "  Tried: upload/symptoroute-v*.zip, /tmp/my-project, $LIVE/source-backup/latest.zip" >&2
  echo "  Manual fallback: curl -fL the live zip, unzip into ${ROOT}, re-run this script." >&2
  exit 1
fi
echo "==> restore source: ${SRC}"

# ── 2. restore the source (never touches .env, db/, upload/, node_modules) ──
case "$SRC" in
  zip:*)
    echo "==> unzipping ${NEWEST_ZIP} over the tree (overwrite, no deletions)"
    unzip -oq "$NEWEST_ZIP" -d "$ROOT"
    ;;
  tmp:*)
    echo "==> rsyncing /tmp/my-project over the tree (no --delete: local extras survive)"
    rsync -a /tmp/my-project/ "$ROOT/"
    ;;
esac

# A backup snapshot can be OLDER than local git history (e.g. fixes committed
# after the zip was built). Surface any downgrade so the agent can decide.
if command -v git >/dev/null 2>&1 && [ -d .git ]; then
  CHANGED="$(git status --short 2>/dev/null | head -8 || true)"
  if [ -n "$CHANGED" ]; then
    echo "==> NOTE: tree differs from git HEAD after restore (the backup snapshot"
    echo "    may predate local commits). Changed/untracked:"
    echo "$CHANGED" | sed 's/^/      /'
    echo "    To recover newer committed versions:  git checkout -- <file>"
  fi
fi

# ── 3. .env (recreate ONLY if missing — never clobber) ─────────────────────
if [ ! -f .env ]; then
  SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  cp .env.example .env
  sed -i.bak "s|^DOCTOR_SESSION_SECRET=.*|DOCTOR_SESSION_SECRET=${SECRET}|" .env && rm -f .env.bak
  echo "==> .env created from .env.example (fresh DOCTOR_SESSION_SECRET)"
else
  echo "==> .env exists — left untouched"
fi

# ── 4. dependencies + database ──────────────────────────────────────────────
echo "==> bun install (postinstall runs prisma generate — may take a while)"
bun install
echo "==> prisma db push + seed (both idempotent)"
mkdir -p db
bunx prisma db push --skip-generate
bun run prisma/scripts/seed.ts

# ── 5. deploy skill (wiped with the sandbox home dir) ───────────────────────
if [ ! -f ~/.agents/skills/embarko-deploy/scripts/deploy.sh ]; then
  echo "==> re-cloning the Embarko deploy skill"
  git clone --depth 1 https://github.com/embarko-ai/skill.git ~/.agents/skills/embarko-deploy
fi

# ── 6. dev server ───────────────────────────────────────────────────────────
bash scripts/start-dev.sh

CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://localhost:3000/ || true)"
echo "==> dev server check: http://localhost:3000 → HTTP ${CODE}"

# ── 7. orientation summary ──────────────────────────────────────────────────
echo ""
echo "=============================================================="
echo " RESTORE COMPLETE"
echo "   source used : ${SRC}"
if [ -f public/docs/RESTORE.md ]; then
  grep -m1 "^- Version:" public/docs/RESTORE.md 2>/dev/null || true
fi
LIVE_VER="$(curl -fsSL --max-time 15 "$LIVE/docs/RESTORE.md" 2>/dev/null | grep -m1 "^- Version:" || true)"
echo "   live app    : ${LIVE}  ${LIVE_VER:-}"
echo "   dev server  : http://localhost:3000 (HTTP ${CODE})"
echo "   next read   : AGENTS-CONTEXT.md (deep context)"
echo ""
echo " REMINDER: deploy token is NOT restored — before the next deploy,"
echo " ask the user for it and save as the BARE first line of"
echo " ~/.embarko/credentials (chmod 600). Then: bash scripts/backup-embarko.sh"
echo "=============================================================="
[ "$CODE" = "200" ] || exit 1
exit 0
