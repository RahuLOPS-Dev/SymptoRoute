/**
 * Round-5 probes (2026-11-15) — Psychiatrist & Dentist seeding.
 *
 * Unlike round3/round4 (matchRedFlag-only), these exercise the FULL
 * decideRoute cascade hermetically, because the new speciality routing
 * spans layers: the red-flag rules (crisis → Psychiatrist CRITICAL,
 * dental trauma → Dentist MODERATE, non-trauma dental → Dentist MODERATE,
 * non-crisis mental-health → Psychiatrist MODERATE), the symptom-rules
 * second layer (EMERGENCIES crisis entry, dental topic, Dentist injury
 * row), and the ordering invariants that keep physical emergencies above
 * the new psych/dental rules.
 *
 * POSITIVES:
 *   - crisis wording -> Psychiatrist / severe / red-flag source
 *   - non-crisis mental-health wording -> Psychiatrist / moderate
 *   - dental trauma -> Dentist / moderate
 *   - ordinary dental complaints (toothache/cavity/gums) -> Dentist
 *
 * NEGATIVES (ordering + FP guards):
 *   - "chest pain + anxious" -> Cardiologist (cardiac beats psych)
 *   - "breathless + panicking" -> NOT Psychiatrist (breathing beats psych)
 *   - "stressed + throat tight" -> NOT Psychiatrist (user40 #28, GP path)
 *   - "jaw clicking" -> NOT Dentist (ortho path, user40 #13)
 *   - "trigeminal + brushing teeth" -> Neurologist (round-4 negative)
 *   - "broke my jaw" -> NOT dental-injury label (stays orthopaedic)
 *   - "low blood sugar + shaky" -> NOT Psychiatrist (endocrine wording)
 *   - "hurt myself at the gym" -> NOT crisis (accidental injury)
 *   - "hyperactive child" -> NOT mental-health label
 *
 * Run: bun scripts/round5-probes.ts
 */
import { decideRoute } from "../src/lib/symptom-pipeline"

type Probe = {
  q: string
  wantSpeciality?: string | string[] // routed speciality must be one of these
  wantSeverity?: "severe" | "moderate" | "mild"
  wantSource?: string                // decision source (red-flag / rule / model…)
  wantDisease?: string[]             // disease/label must include one of these
  mustNotSpeciality?: string[]       // routed speciality must NOT be these
  mustNotDisease?: string[]          // disease/label must NOT include these
}

const PROBES: Probe[] = [
  // ── POSITIVES: crisis → Psychiatrist (severe, red-flag) ──
  {
    q: "I am hearing voices telling me to hurt myself",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["mental-health crisis"],
  },
  {
    q: "i want to kill myself",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["mental-health crisis"],
  },
  // ── POSITIVES: non-crisis mental-health → Psychiatrist (moderate) ──
  {
    q: "I have been feeling depressed and hopeless for the past three weeks",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "moderate",
    mustNotDisease: ["mental-health crisis"],
  },
  {
    q: "i get panic attacks before every exam and i am always anxious",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "moderate",
    mustNotDisease: ["mental-health crisis"],
  },
  {
    q: "constant anxiety, cant stop worrying every night, cant sleep",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "moderate",
    mustNotDisease: ["mental-health crisis"],
  },
  // ── POSITIVES: dental trauma → Dentist (moderate, red-flag) ──
  {
    q: "I fractured my tooth playing cricket",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    wantSource: "red-flag",
    wantDisease: ["dental injury"],
  },
  {
    q: "my tooth got knocked out in a fight",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    wantDisease: ["dental injury"],
  },
  // ── POSITIVES: ordinary dental complaints → Dentist ──
  {
    q: "toothache for three days, pain when drinking cold water",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotDisease: ["dental injury"],
  },
  {
    q: "my gums bleed heavily every single time I brush my teeth",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotDisease: ["dental injury"],
  },
  {
    q: "i think i have a cavity in my back tooth and it is sensitive to sweets",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotDisease: ["dental injury"],
  },
  {
    q: "my wisdom tooth is coming in and the gum around it is swollen",
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
  },
  // ── NEGATIVES: physical emergencies must beat the new psych rule ──
  {
    q: "Severe crushing chest pain radiating to left arm and jaw, with cold sweat, and I feel very anxious",
    wantSpeciality: "Cardiologist",
    mustNotSpeciality: ["Psychiatrist", "Dentist"],
  },
  {
    q: "i am panicking and i cant breathe, my chest feels tight",
    mustNotSpeciality: ["Psychiatrist"],
  },
  {
    q: "Throat feels tight whenever stressed out at work",
    mustNotSpeciality: ["Psychiatrist"],
    mustNotDisease: ["mental-health"],
  },
  {
    q: "my blood sugar is low and i feel shaky and anxious",
    mustNotSpeciality: ["Psychiatrist"],
  },
  // ── NEGATIVES: non-dental paths that share tokens ──
  {
    q: "Weird clicking sound in jaw when chewing food",
    mustNotSpeciality: ["Dentist"],
  },
  {
    q: "excruciating shock-like stabbing pain in cheek and jaw triggered by touching face, eating, or brushing teeth",
    wantSpeciality: "Neurologist",
    mustNotSpeciality: ["Dentist"],
  },
  {
    q: "i broke my jaw in an accident",
    mustNotDisease: ["dental injury", "dental problem"],
  },
  // ── NEGATIVES: accidental-injury / behavioural look-alikes ──
  {
    q: "I hurt myself at the gym lifting weights, shoulder pain",
    mustNotSpeciality: ["Psychiatrist", "Dentist"],
    mustNotDisease: ["mental-health crisis"],
  },
  {
    q: "my son is hyperactive and cannot focus at school",
    mustNotDisease: ["mental-health"],
  },
]

let bad = 0
for (const p of PROBES) {
  const d = decideRoute(p.q)
  const disease = d.disease ?? "(none)"
  const errs: string[] = []

  if (p.wantSpeciality) {
    const wants = Array.isArray(p.wantSpeciality) ? p.wantSpeciality : [p.wantSpeciality]
    if (!wants.includes(d.speciality))
      errs.push(`want-speciality [${wants.join("|")}] (got "${d.speciality}")`)
  }
  if (p.wantSeverity && d.severity !== p.wantSeverity)
    errs.push(`want-severity ${p.wantSeverity} (got ${d.severity})`)
  if (p.wantSource && d.source !== p.wantSource)
    errs.push(`want-source ${p.wantSource} (got ${d.source})`)
  if (p.wantDisease && !p.wantDisease.some((w) => disease.toLowerCase().includes(w.toLowerCase())))
    errs.push(`want-disease [${p.wantDisease.join("|")}] (got "${disease}")`)
  if (p.mustNotSpeciality?.includes(d.speciality))
    errs.push(`must-not-speciality "${d.speciality}"`)
  if (p.mustNotDisease?.some((m) => disease.toLowerCase().includes(m.toLowerCase())))
    errs.push(`must-not-disease [${p.mustNotDisease.join("|")}] (got "${disease}")`)

  if (errs.length) {
    bad++
    console.log(`FAIL "${p.q}" -> ${d.source}/${d.speciality}/${d.severity}/"${disease}" :: ${errs.join("; ")}`)
  } else {
    console.log(`ok   "${p.q}" -> ${d.source} · ${d.speciality} · ${d.severity} · "${disease}"`)
  }
}
console.log(bad === 0 ? `\nAll ${PROBES.length} round-5 probes pass` : `\n${bad} PROBE FAILURES`)
process.exit(bad === 0 ? 0 : 1)
