#!/usr/bin/env bash
# backup-github.sh — push the FULL git history (source-only, secrets never
# tracked) to the user's PRIVATE GitHub repo, as an off-site backup layer
# alongside the Embarko deploy + local zips.
#
# Usage:
#   GITHUB_TOKEN=ghp_xxx bash scripts/backup-github.sh
#   (or save the token as the BARE first line of ~/.github/token, chmod 600)
#
# What it does:
#   1. reads the GitHub PAT from GITHUB_TOKEN or ~/.github/token (never
#      printed, never committed, never written into .git/config)
#   2. resolves the authenticated user via the REST API
#   3. creates the PRIVATE repo <user>/symptoroute if it doesn't exist
#   4. pushes master + tags straight to a token-authenticated URL (no
#      remote is stored — the token can't leak via .git/config)
#   5. verifies the remote branch head matches the local one
#
# Token scope: classic PAT with `repo` (private repo creation + push).
# Fine-grained PAT: Contents read/write (+ Administration read/write when
# the repo needs to be created).
#
# Sandbox note: api.github.com returns 403/rate-limited for UNAUTHENTICATED
# calls from this machine's shared IP — that is expected and does NOT affect
# this script (all its API calls are authenticated).
set -euo pipefail
cd "$(dirname "$0")/.."

REPO_NAME="${GITHUB_REPO:-symptoroute}"

# ── 1. token ────────────────────────────────────────────────────────────────
TOKEN="${GITHUB_TOKEN:-}"
if [ -z "$TOKEN" ] && [ -f ~/.github/token ]; then
  TOKEN="$(head -1 ~/.github/token | tr -d '\r\n')"
fi
if [ -z "$TOKEN" ]; then
  cat >&2 <<'EOF'
==> NOT PUSHED: GitHub token missing.
    Fix: export GITHUB_TOKEN=... (classic PAT, repo scope) or save it as the
    bare first line of ~/.github/token (chmod 600), then re-run:
      bash scripts/backup-github.sh
EOF
  exit 1
fi
AUTH="Authorization: token $TOKEN"

# ── 2. authenticated user ───────────────────────────────────────────────────
USER="$(curl -sf --max-time 30 -H "$AUTH" https://api.github.com/user \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["login"])')" \
  || { echo "!! Could not authenticate with the token (check scope/expiry)." >&2; exit 1; }
echo "==> GitHub user: $USER"

FULL="$USER/$REPO_NAME"

# ── 3. create private repo if missing ──────────────────────────────────────
if curl -sf --max-time 30 -o /dev/null -H "$AUTH" "https://api.github.com/repos/$FULL"; then
  echo "==> repo $FULL exists"
else
  echo "==> creating PRIVATE repo $FULL"
  curl -sf --max-time 30 -H "$AUTH" -X POST https://api.github.com/user/repos \
    -d "{\"name\":\"$REPO_NAME\",\"private\":true,\"description\":\"SymptoRoute - AI symptom routing + doctor appointments (Next.js). Off-site git backup mirror.\"}" \
    >/dev/null \
  || { echo "!! Repo creation failed (does the token have repo/Administration scope?)" >&2; exit 1; }
fi

# ── 4. push master + tags (token used per-invocation only) ─────────────────
# Plain push, no force: if the remote ever diverges (someone pushed to the
# GitHub mirror separately), we WANT the loud failure instead of a history
# overwrite.
REMOTE_URL="https://x-access-token:${TOKEN}@github.com/${FULL}.git"
echo "==> pushing master + tags to $FULL"
git push "$REMOTE_URL" master:master --tags 2>&1 \
  | sed -E 's#x-access-token:[^@]*@#x-access-token:***@#g'

# ── 5. verify ───────────────────────────────────────────────────────────────
LOCAL_SHA="$(git rev-parse master)"
REMOTE_SHA="$(curl -sf --max-time 30 -H "$AUTH" \
  "https://api.github.com/repos/$FULL/branches/master" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["commit"]["sha"])')"
if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  echo "==> VERIFIED: $FULL master @ ${REMOTE_SHA:0:12} == local"
  echo "    Off-site git backup layer is live."
else
  echo "!! MISMATCH: local $LOCAL_SHA remote $REMOTE_SHA" >&2
  exit 1
fi
