/**
 * symptom-pipeline.ts — the SINGLE decision function for symptom routing.
 *
 * One function composes the whole deterministic cascade, in the exact order
 * the safety design requires:
 *
 *   0. input sanity guard (abuse/injection/length)      → "rejected"
 *   1. cardiac override (inside nb-predict, typo-tolerant) → "cardiac-rule"
 *   2. red-flag rules (stroke, DKA, ectopic, breathing…)  → "red-flag"
 *   3. emergency keywords (overdose, choking, bleeding…)  → "emergency-rule"
 *   4. APPROVED doctor/admin corrections (learning layer) → "correction-override"
 *   5. statistical model (LogReg v3 dual heads)           → "model"
 *   6. rule routing (disease topics + injury matrix)      → "rule"
 *   7. conversational fallback                            → "non-medical" | "vague"
 *
 * WHY THIS FILE EXISTS (external review, 2026-11-13): the analyze route used
 * to inline this cascade, so every gate/probe/harness had to REIMPLEMENT it —
 * and reimplementations drifted (the review found emergencies were only
 * checked AFTER the statistical model, letting "I took an overdose … feel
 * dizzy and sleepy" answer "hypoglycemia / Endocrinologist, mild"). Now the
 * route, the gold gate and the acceptance harness all call decideRoute(), so
 * there is exactly one cascade to fix.
 *
 * CASCADE-ORDER INVARIANTS (do not regress):
 *   - every safety layer (1-3) runs BEFORE the correction layer, so no
 *     approved correction can ever redirect an emergency;
 *   - emergencies (3) run BEFORE the model — keyword wiring outranks
 *     statistics;
 *   - the correction layer is injectable (opts.correction) because it needs
 *     the database; decideRoute itself stays pure/synchronous so gates and
 *     tests can run it hermetically.
 *
 * The API response contract is unchanged: the analyze route maps these
 * fine-grained sources onto the public routing_source values
 * ("safety-rule" | "correction-override" | "model" | "fallback").
 */
import { sanitizeSymptomInput } from "./input-safety"
import { nbPredict, activeModelVersion, type NBPrediction } from "./nb-predict"
import { matchRedFlag, type RedFlag } from "./red-flags"
import { matchEmergency, routeWithoutLLM, routeFallback, type RuleRoute } from "./symptom-rules"
import type { ApprovedCorrection } from "./corrections"

export type RouteSource =
  | "rejected"
  | "cardiac-rule"
  | "red-flag"
  | "emergency-rule"
  | "correction-override"
  | "model"
  | "rule"
  | "non-medical"
  | "vague"

export type RouteDecision = {
  source: RouteSource
  speciality: string // "" for non-medical / rejected
  severity: "severe" | "moderate" | "mild" | "unrated"
  disease: string | null
  confidence: number // 0-100, meaningful for "model" only
  extractedSymptoms: string[]
  advisory: string | null // final advisory (safety note or enriched note)
  message: string | null // rejection message when source === "rejected"
  // layer payloads, for the API response builder:
  nb: NBPrediction
  redFlag?: RedFlag
  emergency?: RuleRoute
  ruleRoute?: RuleRoute
  override?: ApprovedCorrection
  nonMedicalNote?: string
}

// Cardiac advisories now carry the ambulance instruction in the payload too
// (the UI red banner covers it visually; API consumers need it in text).
export const CARDIAC_ADVISORY =
  "Possible heart-related problem — this can be an emergency. If the pain is sudden, crushing or severe, call 108/112 now rather than waiting for an appointment. This is not a diagnosis."

// Advisory supplements for non-safety routes (external review #10/#20): the
// model may route dental pain or low-mood presentations correctly, but the
// useful guidance ("see a dentist", "here is a helpline") used to be lost
// because it only lived in rule-layer advisories. Enriched here without
// changing any routing decision.
export function supplementAdvisory(text: string): string | null {
  const t = text.toLowerCase()
  if (/\b(tooth ?ache|tooth|teeth|gums?|dental|molars?|wisdom tooth)\b/.test(t)) {
    return "Dental pain is best treated by a dentist — you can book one right here on this platform. Until your visit, rinse with warm salt water, avoid very hot or cold foods, and paracetamol per the label can help the pain. Facial swelling or fever means seek urgent care."
  }
  if (
    /\b(sad|sadness|hopeless|low mood|loss of interest|depress\w*|insomnia|cannot sleep|cant sleep|crying a lot|feeling empty|worthless|no motivation|very anxious|anxiety)\b/.test(t) &&
    !/\bsuicid\w*\b|\bself[- ]harm\b|\bkill myself\b|\bend my life\b/.test(t)
  ) {
    return "If you have been feeling this way for more than two weeks, please discuss it with a doctor — effective help exists. Tele-MANAS (14416 or 1800-891-4416) is a free 24×7 mental-health helpline if you would like to talk to someone right now."
  }
  return null
}

function baseDecision(partial: Partial<RouteDecision> & { source: RouteSource; nb: NBPrediction }): RouteDecision {
  return {
    speciality: "",
    severity: "unrated",
    disease: null,
    confidence: 0,
    extractedSymptoms: partial.nb.matched_symptoms,
    advisory: null,
    message: null,
    ...partial,
  }
}

/**
 * Run the full routing cascade on a raw user input.
 *
 * @param raw the raw user text (sanitisation runs inside)
 * @param opts.correction a pre-resolved APPROVED correction for this
 *        presentation (the analyze route resolves it against the DB before
 *        calling). It is applied at layer 4 — AFTER every safety layer — so
 *        emergencies can never be overridden. Hermetic callers (gates,
 *        tests) simply omit it.
 */
export function decideRoute(raw: string, opts?: { correction?: ApprovedCorrection | null }): RouteDecision {
  // ── 0. sanity guard ──
  const sanity = sanitizeSymptomInput(raw)
  if (!sanity.ok) {
    return baseDecision({ source: "rejected", nb: emptyNb(), message: sanity.message })
  }
  const symptomsText = sanity.cleaned

  // ── 1. statistical prediction (also carries the cardiac override) ──
  const nb = nbPredict(symptomsText)
  if (nb.rule_triggered) {
    return baseDecision({
      source: "cardiac-rule",
      speciality: "Cardiologist",
      severity: "severe",
      disease: nb.predicted_disease,
      advisory: CARDIAC_ADVISORY,
      nb,
    })
  }

  // ── 2. red-flag rules (stroke, breast lump, DKA, ectopic, breathing…) ──
  const rf = matchRedFlag(symptomsText)
  if (rf) {
    return baseDecision({
      source: "red-flag",
      speciality: rf.speciality,
      severity: rf.severity === "critical" ? "severe" : rf.severity,
      disease: rf.label,
      advisory: rf.advisory,
      nb,
      redFlag: rf,
    })
  }

  // ── 3. emergency keywords — BEFORE the model and BEFORE corrections ──
  const em = matchEmergency(symptomsText)
  if (em) {
    return baseDecision({
      source: "emergency-rule",
      speciality: em.recommended_speciality,
      severity: "severe",
      disease: em.predicted_disease,
      advisory: em.advisory_note,
      nb,
      emergency: em,
    })
  }

  // ── 4. approved corrections (learning layer — never above safety) ──
  const override = opts?.correction ?? null
  if (override) {
    return baseDecision({
      source: "correction-override",
      speciality: override.correctedSpeciality,
      severity: override.correctedSeverity === "severe" ? "severe" : override.correctedSeverity === "moderate" ? "moderate" : "mild",
      disease: override.correctedDisease ?? nb.predicted_disease,
      advisory: override.note || null,
      nb,
      override,
    })
  }

  // ── 5. statistical model with a real posterior ──
  if (nb.predicted_disease) {
    return baseDecision({
      source: "model",
      speciality: nb.speciality,
      severity: nb.severity === "critical" ? "severe" : nb.severity,
      disease: nb.predicted_disease,
      confidence: nb.model_confidence,
      advisory: supplementAdvisory(symptomsText),
      nb,
    })
  }

  // ── 6. rule routing (disease topics + injury matrix) ──
  const ruleRoute = routeWithoutLLM(symptomsText)
  if (ruleRoute) {
    return baseDecision({
      source: "rule",
      speciality: ruleRoute.recommended_speciality,
      severity: ruleRoute.severity === "critical" ? "severe" : ruleRoute.severity,
      disease: ruleRoute.predicted_disease,
      advisory: ruleRoute.advisory_note ?? supplementAdvisory(symptomsText),
      nb,
      ruleRoute,
    })
  }

  // ── 7. conversational fallback ──
  const fallback = routeFallback(symptomsText)
  // Non-medical ONLY when the extractor also found nothing. Hinglish or
  // single-symptom input extracted real symptoms, so it is medical-but-vague
  // → GP ("vague"), not a conversational "that's not a symptom" reply.
  if (!fallback.is_medical && nb.matched_symptoms.length === 0) {
    return baseDecision({
      source: "non-medical",
      severity: "unrated",
      advisory: null,
      nb,
      nonMedicalNote: fallback.non_medical_note ?? undefined,
    })
  }
  return baseDecision({
    source: "vague",
    speciality: "General physician",
    severity: "mild",
    advisory: supplementAdvisory(symptomsText),
    nb,
  })
}

function emptyNb(): NBPrediction {
  return {
    predicted_disease: "",
    model_confidence: 0,
    top_3: [],
    severity: "mild",
    speciality: "General physician",
    matched_symptoms: [],
    symptom_count: 0,
    cardiac_override: { triggered: false, reason: "not evaluated" },
    rule_triggered: false,
    model_version: activeModelVersion(),
  }
}
