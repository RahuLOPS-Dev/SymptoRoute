#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# retrain-validate.sh — the periodic-retraining gate of the
# learning-from-corrections loop.
#
# The two-layer design (see src/lib/corrections.ts):
#   Layer 1 (always on):  approved corrections act as deterministic overrides
#                         at inference time — effective the second they are
#                         approved, no retraining needed.
#   Layer 2 (this script): periodically fold approved corrections back into
#                         the statistical model so the LEARNING generalises
#                         to unseen phrasings, not just the corrected texts.
#
# Faculty constraints honoured here:
#   • training happens OFFLINE (Kaggle notebook — scripts/kaggle-train-model.py);
#     this script only prepares the verified data and gates the deployment.
#   • ONLY doctor/admin-approved corrections are exported (weak patient
#     signals and rejected rows physically cannot reach the training file).
#   • a candidate model may replace public/nb-model.json ONLY after the
#     20-case gold set passes with ZERO regressions (scripts/gold-gate.ts).
#   • nothing auto-deploys — a human runs the swap and the Embarko backup
#     flow (scripts/backup-embarko.sh) manually.
#
# Usage:
#   bash scripts/retrain-validate.sh                # export + threshold check
#   bash scripts/retrain-validate.sh --check-gold   # also run the gold gate
#                                                   # (against the CURRENT
#                                                   # public/nb-model.json)
# Environment:
#   RETRAIN_THRESHOLD  approved-correction count that justifies a retrain
#                     (default 50)
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
cd "$(dirname "$0")/.."

THRESHOLD="${RETRAIN_THRESHOLD:-50}"

echo "── retrain-validate ─────────────────────────────────────────────"
echo "1/2  exporting approved corrections (verified rows only)…"

EXPORT_OUT="$(bun run scripts/export-approved-corrections.ts)"
echo "$EXPORT_OUT" | sed 's/^/     /'

COUNT="$(echo "$EXPORT_OUT" | tail -n 1)"
COUNT="${COUNT#APPROVED_COUNT=}"
if ! [[ "$COUNT" =~ ^[0-9]+$ ]]; then COUNT=0; fi

echo
if (( COUNT >= THRESHOLD )); then
  echo "✔ $COUNT approved correction(s) ≥ threshold $THRESHOLD."
  echo "  → A retrain is justified. Copy scripts/approved-corrections.csv into"
  echo "    the Kaggle notebook (scripts/kaggle-train-model.py), train a candidate,"
  echo "    download it, then re-run:"
  echo "        RETRAIN_THRESHOLD=0 bash scripts/retrain-validate.sh --check-gold"
  echo "    with the candidate swapped in, and only deploy on a clean gate."
else
  echo "✔ $COUNT approved correction(s) < threshold $THRESHOLD — no retrain needed."
  echo "  (The override layer already covers every approved correction"
  echo "   deterministically; retraining only adds generalisation.)"
fi

if [[ "${1:-}" == "--check-gold" ]]; then
  echo
  echo "2/2  running the 20-case zero-regression gold gate…"
  echo "     (evaluates the CURRENT public/nb-model.json)"
  bun run scripts/gold-gate.ts
else
  echo
  echo "2/2  gold gate skipped (pass --check-gold to run it)"
fi
