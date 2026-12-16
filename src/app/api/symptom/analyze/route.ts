import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { toPublicDoctor } from "@/lib/auth"
import { sanitizeSymptomInput } from "@/lib/input-safety"
import { extractSymptoms, specPosteriorFor } from "@/lib/nb-predict"
import { matchApprovedCorrection, severityToSlotWindow } from "@/lib/corrections"
import { decideRoute, CARDIAC_ADVISORY } from "@/lib/symptom-pipeline"
import { carePlanFor } from "@/lib/care-plans"
import { normalizeMedicalSpellings } from "@/lib/spelling"
import { slidingWindowAllowed, clientIp } from "@/lib/rate-limit"
import type { SymptomAnalysis, PublicDoctor } from "@/lib/types"

// The exact speciality strings stored in the Doctor table. Any routing
// decision (model, rules, corrections) must map onto one of these so the
// downstream doctor query always matches.
const KNOWN_SPECIALITIES = [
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

const SAFE_FALLBACK_SPECIALITY = "General physician"
const CONFIDENCE_THRESHOLD = 60

// Allow the LLM's preferred spelling to map onto our seeded spelling.
const SPECIALITY_ALIASES: Record<string, string> = {
  "General Physician": "General physician",
  "General physician": "General physician",
  Gynecologist: "Gynecologist",
  Dermatologist: "Dermatologists",
  Dermatologists: "Dermatologists",
  Gastroenterologist: "Gastroenterologist",
  Cardiologist: "Cardiologist",
  Neurologist: "Neurologist",
  Pulmonologist: "Pulmonologist",
  Endocrinologist: "Endocrinologist",
  Orthopedist: "Orthopedist",
  "Orthopaedic Surgeon": "Orthopedist",
  Rheumatologist: "Rheumatologist",
  "ENT Specialist": "ENT Specialist",
  Urologist: "Urologist",
  "General Surgeon": "General Surgeon",
  "Vascular Surgeon": "Vascular Surgeon",
  "Infectious Disease Specialist": "Infectious Disease Specialist",
  Pediatrician: "Pediatricians",
  Pediatricians: "Pediatricians",
  Oncologist: "Oncologist",
  Ophthalmologist: "Ophthalmologist",
  "Eye Specialist": "Ophthalmologist",
  Psychiatrist: "Psychiatrist",
  Psychiatrists: "Psychiatrist",
  "Psychiatric": "Psychiatrist",
  Dentist: "Dentist",
  Dentists: "Dentist",
  "Dental Surgeon": "Dentist",
  "Dental Specialist": "Dentist",
}

function normaliseSpeciality(raw: string): string {
  const trimmed = raw.trim()
  if (SPECIALITY_ALIASES[trimmed]) return SPECIALITY_ALIASES[trimmed]
  for (const k of Object.keys(SPECIALITY_ALIASES)) {
    if (k.toLowerCase() === trimmed.toLowerCase()) return SPECIALITY_ALIASES[k]
  }
  return SAFE_FALLBACK_SPECIALITY
}

// Grammatically correct speciality phrase for summaries: plural seeded
// names ("Dermatologists", "Pediatricians") take no article, singular ones
// take "a" ("a Cardiologist"), vowel-sound names take "an" ("an ENT
// Specialist", "an Orthopedist", "an Infectious Disease Specialist").
function specPhrase(s: string): string {
  if (/^(ENT|Ophthalmologist|Oncologist|Orthopedist|Endocrinologist|Infectious)/i.test(s)) return `an ${s}`
  if (/s$/i.test(s) && !/physician|Surgeon|Specialist/i.test(s)) return s
  return `a ${s}`
}

// How strongly the ML model backs a deterministic rule routing (0-100),
// for the UI's "model independently agrees" note. Only reported when the
// agreement is meaningful — a safety rule is never weakened by low backing.
function modelAgreementPct(symptomsText: string, speciality: string): number | undefined {
  const p = specPosteriorFor(symptomsText, speciality)
  return p >= 0.4 ? Math.round(p * 1000) / 10 : undefined
}

async function findDoctorsForSpeciality(speciality: string): Promise<{
  doctors: PublicDoctor[]
  specialityUsed: string
  widened: boolean
}> {
  const match = await db.doctor.findMany({ where: { speciality }, orderBy: { createdAt: "asc" } })
  if (match.length > 0) {
    return { doctors: match.map(toPublicDoctor), specialityUsed: speciality, widened: false }
  }
  const fallback = await db.doctor.findMany({
    where: { speciality: SAFE_FALLBACK_SPECIALITY },
    orderBy: { createdAt: "asc" },
  })
  return {
    doctors: fallback.map(toPublicDoctor),
    specialityUsed: SAFE_FALLBACK_SPECIALITY,
    widened: true,
  }
}


export async function POST(req: Request) {
  try {
    // ── Rate limit (live-audit gap): this is the app's most expensive
    // public route (sanitiser + rules + model + DB) and the only one
    // without an app-level limit. 40 requests / minute / IP is far above
    // any human conversation pace (one message = one request) but stops
    // scripted hammering. Friendly message, never a raw error.
    if (!slidingWindowAllowed(`analyze:${clientIp(req)}`, 40, 60_000)) {
      return NextResponse.json(
        { success: false, message: "Too many analyses in a short time — please wait a moment and try again." },
        { status: 429 }
      )
    }

    const body = await req.json().catch(() => null)
    const raw = String(body?.symptomsText ?? "")

    // ── 0. Abuse / safety guard — run BEFORE any routing work or DB access ──
    // (decideRoute re-checks internally; doing it here first keeps abusive
    // inputs from ever reaching the correction-override DB query.)
    const sanity = sanitizeSymptomInput(raw)
    if (!sanity.ok) {
      return NextResponse.json({ success: false, message: sanity.message }, { status: 400 })
    }
    const symptomsText = sanity.cleaned

    // ── Typo tolerance (live-audit report) ──
    // A single misspelled word like "asthama" previously fell through the
    // entire pipeline (medical-keyword gate, red-flags, disease rules, model
    // posterior, extraction vocab all match correct spellings only) and got
    // the "tell me more" fallback. Normalising known misspellings BEFORE any
    // analysis repairs the whole chain at once. The user's original text is
    // untouched for display and for the feedback/corrections store.
    const analysisInput = normalizeMedicalSpellings(symptomsText)

    // ── Correction layer pre-resolution ──
    // decideRoute applies an approved correction at layer 4 (AFTER cardiac,
    // red-flags and emergencies — hard safety invariant), so the route
    // resolves it here and hands it in. Hermetic callers omit it entirely.
    const { matched } = extractSymptoms(analysisInput)
    const correction = await matchApprovedCorrection(analysisInput, matched)

    // ── The single cascade (see src/lib/symptom-pipeline.ts) ──
    // analysisInput = sanitised + spelling-normalised text (NOT raw — the
    // sanitiser strips junk before any regex sees it, and the normaliser
    // fixes typos; both only improve what the rules match against).
    let d = decideRoute(analysisInput, { correction })
    let nb = d.nb

    if (d.source === "rejected") {
      return NextResponse.json({ success: false, message: d.message ?? "Invalid input." }, { status: 400 })
    }

    // ── 0b. Context carry (v68) ──
    // A follow-up like "I have had this since 6 days" is exactly the detail
    // the previous answer ASKED for — but it extracts zero symptoms on its
    // own, so the cascade answers "tell me more" (non-medical) or an empty
    // GP fallback. When that happens AND the request carries the user's
    // earlier messages from this chat, the cascade is re-run on the MERGED
    // conversation. Safety can only improve: the standalone result was one
    // of the two bottom layers (nothing safety-relevant was found in it),
    // and the merged run passes through every safety layer again.
    let mergedContext = false
    let analysisText = analysisInput
    const STANDALONE_INSUFFICIENT = d.source === "non-medical" || d.source === "vague"
    if (STANDALONE_INSUFFICIENT && Array.isArray(body?.history)) {
      // Sanitise each history entry independently (they are user-authored);
      // invalid/abusive entries are dropped, the rest keep their newest-last
      // order. Capped to the last 3 that still fit the input-length budget
      // together with the new message.
      //
      // v80 resource fix: the ARRAY itself is bounded BEFORE the expensive
      // per-entry sanitization cascade (~70 regexes per entry) — a caller
      // used to be able to submit thousands of history strings and burn
      // CPU/memory per request. Only the last 5 entries are ever merged,
      // so anything older is dropped up front.
      const history: string[] = []
      for (const h of body.history.slice(-5)) {
        if (typeof h !== "string") continue
        const s = sanitizeSymptomInput(h)
        if (s.ok) history.push(s.cleaned)
      }
      const parts: string[] = []
      for (let i = history.length - 1; i >= 0; i--) {
        const candidate = [...parts, history[i], analysisInput].join(". ")
        if (candidate.length > 900) break
        parts.unshift(history[i])
      }
      if (parts.length > 0) {
        const mergedRaw = [...parts, analysisInput].join(". ")
        const mergedSanity = sanitizeSymptomInput(mergedRaw)
        if (mergedSanity.ok) {
          const mergedInput = normalizeMedicalSpellings(mergedSanity.cleaned)
          const { matched: mMatched } = extractSymptoms(mergedInput)
          const mergedCorrection = await matchApprovedCorrection(mergedInput, mMatched)
          const md = decideRoute(mergedInput, { correction: mergedCorrection })
          // Use the merged run only when it is strictly better informed:
          // any real route (safety/correction/model/rule) wins outright; a
          // still-vague merged run wins only if it extracted MORE symptoms
          // (a better-informed GP fallback). A merged non-medical result
          // changes nothing.
          const better =
            md.source !== "non-medical" &&
            (md.source !== "vague" || md.nb.matched_symptoms.length > d.nb.matched_symptoms.length)
          if (better) {
            d = md
            nb = md.nb
            mergedContext = true
            analysisText = mergedInput
          }
        }
      }
    }

    // ── 1. Cardiac override — "possible heart-related problem" ──
    if (d.source === "cardiac-rule") {
      const finalSpeciality = normaliseSpeciality(d.speciality)
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      return NextResponse.json({ success: true, data: {
        ai_summary: "Possible heart-related problem — this can be an emergency. Call 108/112 now if the pain is sudden, crushing or severe.",
        extracted_symptoms: nb.matched_symptoms, predicted_disease: d.disease,
        confidence_score: 0, severity: "severe", slot_window: 1, reasoning: [],
        fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null,
        advisory_note: CARDIAC_ADVISORY,
        routing_source: "safety-rule",
        model_agreement: modelAgreementPct(analysisText, specialityUsed),
        merged_context: mergedContext,
      }})
    }

    // ── 2. Red-flag rules (stroke, DKA, ectopic, sick child, breast lump…) ──
    if (d.source === "red-flag" && d.redFlag) {
      const rf = d.redFlag
      const finalSpeciality = normaliseSpeciality(rf.speciality)
      const severity = rf.severity === "critical" ? "severe" : rf.severity
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      const slotWindow = severity === "severe" ? 1 : 3
      return NextResponse.json({ success: true, data: {
        ai_summary: `Based on your description, the AI identified "${rf.label}" (matched by safety rule) and is routing you to ${specPhrase(specialityUsed)}.`,
        extracted_symptoms: nb.matched_symptoms, predicted_disease: rf.label,
        confidence_score: 0, severity, slot_window: slotWindow,
        reasoning: [], fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null, advisory_note: rf.advisory,
        routing_source: "safety-rule",
        model_agreement: modelAgreementPct(analysisText, specialityUsed),
        care_plan: carePlanFor(rf.label),
        merged_context: mergedContext,
      }})
    }

    // ── 3. Emergency keywords (overdose, choking, severe bleeding…) — run
    // BEFORE the statistical model so keyword wiring always outranks it ──
    if (d.source === "emergency-rule" && d.emergency) {
      const em = d.emergency
      const finalSpeciality = normaliseSpeciality(em.recommended_speciality)
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      return NextResponse.json({ success: true, data: {
        ai_summary: `Based on your description, the AI identified "${em.predicted_disease}" (matched by safety rule) and is routing you to ${specPhrase(specialityUsed)}.`,
        extracted_symptoms: nb.matched_symptoms, predicted_disease: em.predicted_disease,
        confidence_score: 0, severity: "severe", slot_window: 1,
        reasoning: [], fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null, advisory_note: em.advisory_note,
        routing_source: "safety-rule",
        model_agreement: modelAgreementPct(analysisText, specialityUsed),
        care_plan: carePlanFor(em.predicted_disease),
        merged_context: mergedContext,
      }})
    }

    // ── 4. Override layer: APPROVED corrections (learning from mistakes) ──
    if (d.source === "correction-override" && d.override) {
      const override = d.override
      const finalSpeciality = normaliseSpeciality(override.correctedSpeciality)
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      const severity = override.correctedSeverity === "severe" ? "severe" : override.correctedSeverity
      const reviewerTag = override.reviewedBy ? ` (verified by ${override.reviewedBy})` : ""
      return NextResponse.json({ success: true, data: {
        ai_summary: `This presentation was previously reviewed by a doctor${reviewerTag}, so the AI is routing you to ${specPhrase(specialityUsed)} based on that verified assessment${override.correctedDisease ? ` ("${override.correctedDisease}")` : ""}.`,
        extracted_symptoms: nb.matched_symptoms,
        predicted_disease: override.correctedDisease ?? nb.predicted_disease,
        confidence_score: 0, severity, slot_window: severityToSlotWindow(override.correctedSeverity),
        reasoning: [], fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null,
        advisory_note: override.note || null,
        routing_source: "correction-override",
        corrected_from: override.correctedDisease ?? override.correctedSpeciality,
        model_agreement: modelAgreementPct(analysisText, specialityUsed),
        care_plan: override.correctedDisease ? carePlanFor(override.correctedDisease) : undefined,
        merged_context: mergedContext,
      }})
    }

    // ── 5. NB prediction with disease — real model confidence ──
    if (d.source === "model") {
      const finalSpeciality = normaliseSpeciality(d.speciality)
      const severity = d.severity
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      const summary = mergedContext
        ? `Taking your earlier description together with this update, the AI suspects "${d.disease}" and is routing you to ${specPhrase(specialityUsed)}.`
        : `Based on your symptoms, the AI suspects "${d.disease}" and is routing you to ${specPhrase(specialityUsed)}.`
      return NextResponse.json({ success: true, data: {
        ai_summary: summary,
        extracted_symptoms: nb.matched_symptoms, predicted_disease: d.disease,
        confidence_score: d.confidence, severity, slot_window: severity === "severe" ? 1 : severity === "moderate" ? 3 : 7,
        reasoning: [], fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null, advisory_note: d.advisory,
        routing_source: "model",
        model_version: nb.model_version, // "mlp-v4" | "logreg-v3" (transparency)
        care_plan: carePlanFor(d.disease ?? ""),
        merged_context: mergedContext,
      }})
    }

    // ── 6. Rule-based routing (disease topics + injury matrix) ──
    if (d.source === "rule" && d.ruleRoute) {
      const ruleRoute = d.ruleRoute
      const finalSpeciality = normaliseSpeciality(ruleRoute.recommended_speciality)
      const severity = ruleRoute.severity === "critical" ? "severe" : ruleRoute.severity
      const { doctors, specialityUsed } = await findDoctorsForSpeciality(finalSpeciality)
      const slotWindow = severity === "severe" ? 1 : severity === "moderate" ? 3 : 7
      const summary = mergedContext
        ? `Together with what you described earlier, the AI identified "${ruleRoute.predicted_disease}" (matched by safety rule) and is routing you to ${specPhrase(specialityUsed)}.`
        : `Based on your description, the AI identified "${ruleRoute.predicted_disease}" (matched by safety rule) and is routing you to ${specPhrase(specialityUsed)}.`
      return NextResponse.json({ success: true, data: {
        ai_summary: summary,
        extracted_symptoms: nb.matched_symptoms, predicted_disease: ruleRoute.predicted_disease,
        confidence_score: 0, severity, slot_window: slotWindow,
        reasoning: [], fallback_applied: false, final_speciality: specialityUsed,
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors, is_medical: true,
        non_medical_note: null, advisory_note: d.advisory,
        routing_source: "safety-rule",
        model_agreement: modelAgreementPct(analysisText, specialityUsed),
        care_plan: carePlanFor(ruleRoute.predicted_disease),
        merged_context: mergedContext,
      }})
    }

    // ── 7. Conversational fallback ──
    // Non-medical ONLY when the extractor also found nothing. Hinglish or
    // single-symptom input ("pet dard ho raha hai" → stomach pain) extracted
    // real symptoms, so it is medical-but-vague → GP, not a conversational
    // "that's not a symptom" reply.
    if (d.source === "non-medical") {
      return NextResponse.json({ success: true, data: {
        ai_summary: d.nonMedicalNote || "", extracted_symptoms: nb.matched_symptoms,
        predicted_disease: null, confidence_score: 0, severity: "unrated", slot_window: 0,
        reasoning: [], fallback_applied: false, final_speciality: "",
        confidence_threshold: CONFIDENCE_THRESHOLD, doctors: [], is_medical: false,
        non_medical_note: d.nonMedicalNote, advisory_note: null,
        routing_source: "fallback",
      }})
    }

    // Medical-but-vague → GP
    const { doctors, specialityUsed } = await findDoctorsForSpeciality("General physician")
    const vagueSummary = mergedContext
      ? `Even with your earlier description included, there still isn't enough for a confident specialist match — a General Physician can examine you first and refer you on.`
      : `Your description didn't contain enough specific symptoms for a confident diagnosis, so the AI is routing you to ${specPhrase(specialityUsed)} for a hands-on examination.`
    return NextResponse.json({ success: true, data: {
      ai_summary: vagueSummary,
      extracted_symptoms: nb.matched_symptoms, predicted_disease: null, confidence_score: 0,
      severity: "mild", slot_window: 7, reasoning: [], fallback_applied: true,
      final_speciality: specialityUsed, confidence_threshold: CONFIDENCE_THRESHOLD,
      doctors, is_medical: true, non_medical_note: null, advisory_note: d.advisory,
      routing_source: "fallback",
      merged_context: mergedContext,
    }})

  } catch (e) {
    // NEVER return error text to the user. Log server-side, return GP fallback.
    console.error("[symptom-analyze] error:", e)
    try {
      const { doctors } = await findDoctorsForSpeciality("General physician")
      return NextResponse.json({ success: true, data: {
        ai_summary: "Your description needs a doctor's evaluation. Routing you to a General Physician.",
        extracted_symptoms: [], predicted_disease: null, confidence_score: 0,
        severity: "mild", slot_window: 7, reasoning: [], fallback_applied: true,
        final_speciality: "General physician", confidence_threshold: 60,
        doctors, is_medical: true, non_medical_note: null, advisory_note: null,
        routing_source: "fallback",
      }})
    } catch {
      return NextResponse.json({ success: true, data: {
        ai_summary: "Please describe your symptoms in more detail.",
        extracted_symptoms: [], predicted_disease: null, confidence_score: 0,
        severity: "unrated", slot_window: 0, reasoning: [], fallback_applied: false,
        final_speciality: "", confidence_threshold: 60, doctors: [],
        is_medical: false, non_medical_note: "Please describe your symptoms in more detail.",
        advisory_note: null, routing_source: "fallback",
      }})
    }
  }
}
