/**
 * care-plans.ts — self-care guide lookup for predicted conditions.
 *
 * Data source: Kaggle behzadhassan/sympscan-symptomps-to-disease (CC0 Public
 * Domain) — the enrichment files (description / precautions / diets /
 * medications / workouts), compiled by scripts/build-care-plans.py into
 * public/care-plans.json keyed by OUR model's disease names (lowercased).
 *
 * The care plan is purely informational patient-education content shown next
 * to the routing result. It never influences routing, severity, or the
 * booking window, and the UI renders a "not a treatment plan" note with it.
 */
import fs from "fs"
import path from "path"

export type CarePlan = {
  disease: string
  description: string
  precautions: string[]
  diet: string[]
  workouts: string[]
  medications: string[]
}

type CarePlanData = Record<string, CarePlan>

let cache: CarePlanData | null = null

function load(): CarePlanData {
  if (cache) return cache
  try {
    const p = path.join(process.cwd(), "public", "care-plans.json")
    cache = JSON.parse(fs.readFileSync(p, "utf-8")) as CarePlanData
  } catch {
    // Missing/corrupt file must never break symptom analysis.
    cache = {}
  }
  return cache
}

/**
 * Exact-name lookup (case-insensitive). Returns null when the predicted
 * condition has no curated care plan — the UI then hides the section.
 * Broad sparse-input labels ("possible digestive condition") intentionally
 * never match, so weak-evidence results stay free of disease-specific advice.
 */
export function carePlanFor(disease: string | null | undefined): CarePlan | null {
  if (!disease) return null
  const key = disease.trim().toLowerCase()
  if (key.length < 3) return null
  return load()[key] ?? null
}
