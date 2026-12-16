/**
 * corrections.ts — the "learning from corrections" override layer.
 *
 * Design (see prisma/schema.prisma Correction model for the workflow):
 *
 *   analyze request
 *     ├─ 1. input sanity guard
 *     ├─ 2. red-flag safety rules      ← NEVER overridden, always first
 *     ├─ 3. THIS OVERRIDE LAYER        ← approved corrections, deterministic
 *     ├─ 4. statistical model (LogReg)
 *     └─ 5. rule/fallback routing
 *
 * An APPROVED correction is a doctor/admin-verified answer for a specific
 * presentation. When the same presentation shows up again (exact text, or a
 * near-identical symptom set), we return the verified answer directly —
 * the statistical model never gets a chance to repeat the mistake.
 *
 * Matching rules (deliberately conservative — the override must never fire
 * on a *different* patient presentation by accident):
 *   • EXACT: normalized symptom text identical to the corrected text
 *   • SET:   symptom-set Jaccard ≥ 0.8 with ≥ 2 symptoms on BOTH sides
 *            (a single symptom like "fever" is far too broad to override on)
 *
 * Safety invariants baked into the callers:
 *   • Red-flag rules run BEFORE this layer, so emergency presentations can
 *     never be redirected by a correction.
 *   • Only status="approved" rows are ever loaded here.
 *
 * Anti-poisoning:
 *   • Patients submit weak signals (rate-limited, pending until reviewed).
 *   • Doctors submit strong signals, but still need admin approval.
 *   • Approving requires doctor/admin auth (see /api/corrections routes).
 *   • This module is read-only at inference time — a bad row can only
 *     misroute the presentations it explicitly matches, is fully auditable,
 *     and can be rejected (which removes it from the layer immediately).
 */

import { db } from "@/lib/db"

// ── Types ───────────────────────────────────────────────────────────────────

export type ApprovedCorrection = {
  id: string
  symptomsText: string
  symptoms: string[]
  correctedDisease: string | null
  correctedSpeciality: string
  correctedSeverity: string
  note: string
  reviewedBy: string
  reviewedAt: Date | null
  // precomputed match keys
  _normText: string
  _symptomSet: Set<string>
}

export type CorrectionDTO = {
  id: string
  symptomsText: string
  symptoms: string[]
  predictedDisease: string | null
  predictedSpeciality: string
  correctedDisease: string | null
  correctedSpeciality: string
  correctedSeverity: string
  note: string
  source: string
  status: string
  submittedBy: string
  reviewedBy: string
  createdAt: string
  reviewedAt: string | null
}

// ── Normalization (mirrors nb-predict text handling, kept dependency-free) ──

function norm(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function parseSymptoms(json: string): string[] {
  try {
    const arr = JSON.parse(json)
    if (Array.isArray(arr)) return arr.map((s) => norm(String(s))).filter(Boolean)
  } catch {
    /* corrupted row → treat as empty */
  }
  return []
}

export function toCorrectionDTO(row: {
  id: string
  symptomsText: string
  symptoms: string
  predictedDisease: string | null
  predictedSpeciality: string
  correctedDisease: string | null
  correctedSpeciality: string
  correctedSeverity: string
  note: string
  source: string
  status: string
  submittedBy: string
  reviewedBy: string
  createdAt: Date
  reviewedAt: Date | null
}): CorrectionDTO {
  return {
    id: row.id,
    symptomsText: row.symptomsText,
    symptoms: parseSymptoms(row.symptoms),
    predictedDisease: row.predictedDisease,
    predictedSpeciality: row.predictedSpeciality,
    correctedDisease: row.correctedDisease,
    correctedSpeciality: row.correctedSpeciality,
    correctedSeverity: row.correctedSeverity,
    note: row.note,
    source: row.source,
    status: row.status,
    submittedBy: row.submittedBy,
    reviewedBy: row.reviewedBy,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
  }
}

// ── Approved-correction cache ───────────────────────────────────────────────
// Inference-time lookup must stay cheap: analyze already does a model pass.
// SQLite reads are fast, but we still memoize for the TTL below so bursts of
// analyses don't re-query identical data. Any approval/rejection invalidates
// the cache immediately (see invalidateCorrectionCache) so a correction is
// effective the moment it is approved — "same day", usually same second.

const CACHE_TTL_MS = 30_000
let _cache: { at: number; rows: ApprovedCorrection[] } | null = null

export function invalidateCorrectionCache(): void {
  _cache = null
}

export async function getApprovedCorrections(): Promise<ApprovedCorrection[]> {
  if (_cache && Date.now() - _cache.at < CACHE_TTL_MS) return _cache.rows
  const rows = await db.correction.findMany({ where: { status: "approved" } })
  const parsed: ApprovedCorrection[] = rows.map((r) => {
    const symptoms = parseSymptoms(r.symptoms)
    return {
      id: r.id,
      symptomsText: r.symptomsText,
      symptoms,
      correctedDisease: r.correctedDisease,
      correctedSpeciality: r.correctedSpeciality,
      correctedSeverity: r.correctedSeverity,
      note: r.note,
      reviewedBy: r.reviewedBy,
      reviewedAt: r.reviewedAt,
      _normText: norm(r.symptomsText),
      _symptomSet: new Set(symptoms),
    }
  })
  _cache = { at: Date.now(), rows: parsed }
  return parsed
}

// ── Matching ────────────────────────────────────────────────────────────────

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  const uni = a.size + b.size - inter
  return uni === 0 ? 0 : inter / uni
}

export const OVERRIDE_JACCARD_THRESHOLD = 0.8
export const OVERRIDE_MIN_SYMPTOMS = 2

/**
 * Find the approved correction that matches this presentation, if any.
 * Exact normalized-text match wins immediately; otherwise the best
 * symptom-set Jaccard ≥ 0.8 (with ≥ 2 symptoms on both sides) wins.
 * Returns null when nothing matches — the caller falls through to the model.
 */
export async function matchApprovedCorrection(
  symptomsText: string,
  extractedSymptoms: string[]
): Promise<ApprovedCorrection | null> {
  const approved = await getApprovedCorrections()
  if (approved.length === 0) return null

  const normText = norm(symptomsText)
  const inputSet = new Set(extractedSymptoms.map((s) => norm(s)).filter(Boolean))

  let best: ApprovedCorrection | null = null
  let bestJ = 0
  for (const c of approved) {
    // 1. Exact presentation text → deterministic hit, done.
    if (normText.length > 0 && c._normText === normText) return c
    // 2. Near-identical symptom sets (conservative threshold).
    if (
      inputSet.size >= OVERRIDE_MIN_SYMPTOMS &&
      c._symptomSet.size >= OVERRIDE_MIN_SYMPTOMS
    ) {
      const j = jaccard(inputSet, c._symptomSet)
      if (j >= OVERRIDE_JACCARD_THRESHOLD && j > bestJ) {
        best = c
        bestJ = j
      }
    }
  }
  return best
}

// ── Patient-feedback rate limiting (weak-signal poisoning defense) ─────────
// In-memory sliding window: max 5 submissions per hour per identity key
// (user id when logged in, client IP otherwise). Server restart clears it —
// acceptable for a throttle whose job is to stop trivial spam/poisoning, not
// to be a durable quota.

const RATE_MAX = 5
const RATE_WINDOW_MS = 60 * 60 * 1000
const _rate = new Map<string, number[]>()

export function patientFeedbackAllowed(key: string): boolean {
  const now = Date.now()
  const hits = (_rate.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS)
  if (hits.length >= RATE_MAX) {
    _rate.set(key, hits)
    return false
  }
  hits.push(now)
  _rate.set(key, hits)
  return true
}

// ── Severity helpers ────────────────────────────────────────────────────────

export function severityToSlotWindow(sev: string): number {
  return sev === "severe" ? 1 : sev === "moderate" ? 3 : 7
}

// The 20 exact speciality strings seeded in the Doctor table. Shared by the
// feedback/correction routes for validation (kept in sync with the analyze
// route's KNOWN_SPECIALITIES).
export const CORRECTABLE_SPECIALITIES = [
  "General physician",
  "Gynecologist",
  "Dermatologists",
  "Gastroenterologist",
  "Cardiologist",
  "Neurologist",
  "Pulmonologist",
  "Endocrinologist",
  "Orthopedist",
  "Rheumatologist",
  "ENT Specialist",
  "Urologist",
  "General Surgeon",
  "Vascular Surgeon",
  "Infectious Disease Specialist",
  "Pediatricians",
  "Oncologist",
  "Ophthalmologist",
  "Psychiatrist",
  "Dentist",
] as const

export function isCorrectableSpeciality(s: string): boolean {
  return (CORRECTABLE_SPECIALITIES as readonly string[]).includes(s)
}

export function isSeverity(s: string): boolean {
  return ["mild", "moderate", "severe"].includes(s)
}
