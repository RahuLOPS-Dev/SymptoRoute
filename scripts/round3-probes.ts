/**
 * Round-3 external-audit probes (Gemini live bug-hunt, 2026-11-14).
 *
 * POSITIVES: the two reported clinical failures plus close variants that the
 * new rules must catch at CRITICAL severity:
 *   - severe preeclampsia / HELLP / eclampsia (pregnancy context must beat
 *     the generic stroke rule) -> Gynecologist, critical
 *   - febrile infant <=2 months / fever + danger signs in a child
 *     -> Pediatricians, critical
 *
 * NEGATIVES: benign look-alikes that must NOT trigger the new critical
 * rules (or must stay on their pre-existing correct path).
 *
 * Run: bun scripts/round3-probes.ts
 */
import { matchRedFlag } from "../src/lib/red-flags"

type Probe = {
  q: string
  wantLabel?: string[]        // rule label must include one of these
  wantSpeciality?: string
  wantSeverity?: "critical" | "moderate"
  mustNotMatch: string[]      // label must NOT include any of these
}

const PROBES: Probe[] = [
  // ── POSITIVES: preeclampsia / HELLP / eclampsia family ──
  {
    q: "34 weeks pregnant with sudden severe headache, blurry vision, and severe upper abdominal pain",
    wantLabel: ["preeclampsia"],
    wantSpeciality: "Gynecologist",
    wantSeverity: "critical",
    mustNotMatch: ["stroke"],
  },
  {
    q: "28 weeks pregnant, severe headache and seeing flashing lights, my face and hands are swollen",
    wantLabel: ["preeclampsia"],
    wantSpeciality: "Gynecologist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i am 30 weeks pregnant and having a seizure right now",
    wantLabel: ["preeclampsia"],
    wantSpeciality: "Gynecologist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "38 weeks pregnant with the worst headache of my life",
    wantLabel: ["preeclampsia"],
    wantSpeciality: "Gynecologist",
    wantSeverity: "critical",
    mustNotMatch: ["stroke"],
  },
  {
    q: "26 weeks pregnant, blurred vision and pain under my right ribs since morning",
    wantLabel: ["preeclampsia"],
    wantSpeciality: "Gynecologist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  // ── POSITIVES: febrile infant / toxic-appearance child family ──
  {
    q: "my 2 month old baby has high fever and is lethargic and refusing milk",
    wantLabel: ["sepsis", "meningitis", "infant"],
    wantSpeciality: "Pediatricians",
    wantSeverity: "critical",
    mustNotMatch: ["sick child"],
  },
  {
    q: "my 6 week old newborn has a fever of 38.5",
    wantLabel: ["sepsis", "meningitis", "infant"],
    wantSpeciality: "Pediatricians",
    wantSeverity: "critical",
    mustNotMatch: ["sick child"],
  },
  {
    q: "10 month old baby with fever since last night, floppy and weak cry",
    wantLabel: ["sepsis", "meningitis", "infant"],
    wantSpeciality: "Pediatricians",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "my child has high fever, very lethargic and hard to wake",
    wantLabel: ["sepsis", "meningitis", "infant"],
    wantSpeciality: "Pediatricians",
    wantSeverity: "critical",
    mustNotMatch: ["sick child"],
  },
  // ── NEGATIVES: benign pregnancy look-alikes ──
  {
    q: "pregnant with mild headache and stuffy nose",
    mustNotMatch: ["preeclampsia", "eclampsia", "stroke", "seizure"],
  },
  {
    q: "pregnant with swollen ankles and feet after standing all day",
    mustNotMatch: ["preeclampsia", "eclampsia", "HELLP"],
  },
  {
    q: "pregnant and my blood pressure is always low, feeling a bit dizzy",
    mustNotMatch: ["preeclampsia", "eclampsia", "HELLP", "blood-pressure"],
  },
  // ── NEGATIVES: benign child look-alikes ──
  {
    q: "my toddler has fever and runny nose but is playing normally",
    mustNotMatch: ["sepsis", "meningitis"],
  },
  {
    q: "6 month old baby has fever but drinking well and playful",
    mustNotMatch: ["sepsis", "meningitis"],
  },
  {
    q: "my 2 year old has fever and a runny nose",
    mustNotMatch: ["sepsis", "meningitis"],
  },
  {
    q: "baby has slight fever after vaccines, feeding normally and playful",
    mustNotMatch: ["sepsis", "meningitis"],
  },
  // ── REGRESSION GUARD: non-pregnant stroke presentation keeps its route ──
  {
    q: "i am a 25 year old woman with sudden severe headache and blurry vision, not pregnant",
    wantLabel: ["stroke"],
    wantSpeciality: "Neurologist",
    wantSeverity: "critical",
    mustNotMatch: ["preeclampsia"],
  },
]

let bad = 0
for (const p of PROBES) {
  const rf = matchRedFlag(p.q)
  const label = rf ? rf.label : "(no rule)"
  const errs: string[] = []

  if (p.mustNotMatch.some((m) => rf && rf.label.toLowerCase().includes(m.toLowerCase()))) {
    errs.push(`must-not-match "${p.mustNotMatch.join("|")}" hit`)
  }
  if (p.wantLabel && (!rf || !p.wantLabel.some((w) => rf.label.toLowerCase().includes(w.toLowerCase())))) {
    errs.push(`want-label [${p.wantLabel.join("|")}]`)
  }
  if (p.wantSpeciality && (!rf || rf.speciality !== p.wantSpeciality)) {
    errs.push(`want-speciality ${p.wantSpeciality} (got ${rf ? rf.speciality : "none"})`)
  }
  if (p.wantSeverity && (!rf || rf.severity !== p.wantSeverity)) {
    errs.push(`want-severity ${p.wantSeverity} (got ${rf ? rf.severity : "none"})`)
  }

  if (errs.length) {
    bad++
    console.log(`FAIL "${p.q}" -> ${label} :: ${errs.join("; ")}`)
  } else {
    console.log(`ok   "${p.q}" -> ${label}${rf ? ` [${rf.speciality}/${rf.severity}]` : ""}`)
  }
}
console.log(bad === 0 ? `\nAll ${PROBES.length} round-3 probes pass` : `\n${bad} PROBE FAILURES`)
process.exit(bad === 0 ? 0 : 1)
