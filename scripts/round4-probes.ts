/**
 * Round-4 external-audit probes (Gemini live bug-hunt report #2, 2026-11-15).
 *
 * POSITIVES: the two reported clinical failures plus close variants:
 *   - Bug A: self-harm / psychiatric-crisis wording ("hearing voices telling
 *     me to hurt myself" was live-scored "ENT Specialist, mild, no banner")
 *     -> mental-health crisis rule, Psychiatrist, critical
 *     (routed General physician until 2026-11-15, when Psychiatrists were
 *     seeded — the rule speciality moved with the seeding)
 *   - Bug B: dental trauma ("fractured tooth" was live-routed to an
 *     Orthopedist) -> dental injury interception, Dentist, moderate
 *     (routed General physician until 2026-11-15, when Dentists were
 *     seeded)
 *
 * NEGATIVES: benign look-alikes that must NOT trigger the new rules —
 * accidental-injury wording ("I hurt myself at the gym"), chronic dental
 * complaints ("gums bleed when I brush"), "muffled hearing" (ENT path),
 * trigeminal neuralgia with "brushing teeth" (Neurologist path), and
 * "broke my jaw" (stays orthopaedic).
 *
 * Run: bun scripts/round4-probes.ts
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
  // ── POSITIVES: mental-health crisis family (Bug A) ──
  {
    q: "I am hearing voices telling me to hurt myself",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i want to kill myself",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i have been feeling very suicidal lately",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "my son says he wants to hurt himself",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i hear voices in my head every night",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i am having hallucinations and i am scared",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i feel like harming myself",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "everyone would be better off dead including me",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  {
    q: "i dont want to live anymore",
    wantLabel: ["mental-health crisis"],
    wantSpeciality: "Psychiatrist",
    wantSeverity: "critical",
    mustNotMatch: [],
  },
  // ── POSITIVES: dental trauma family (Bug B) ──
  {
    q: "I fractured my tooth playing cricket",
    wantLabel: ["dental injury"],
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotMatch: ["bone/joint"],
  },
  {
    q: "i fell and broke my front tooth",
    wantLabel: ["dental injury"],
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotMatch: [],
  },
  {
    q: "my tooth got knocked out in a fight",
    wantLabel: ["dental injury"],
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotMatch: [],
  },
  {
    q: "i chipped my molar on a hard stone in the food",
    wantLabel: ["dental injury"],
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotMatch: [],
  },
  {
    q: "i think my tooth is loose after the cricket ball hit my face",
    wantLabel: ["dental injury"],
    wantSpeciality: "Dentist",
    wantSeverity: "moderate",
    mustNotMatch: [],
  },
  // ── NEGATIVES: accidental-injury wording must NOT be crisis-flagged ──
  {
    q: "I hurt myself at the gym lifting weights, shoulder pain",
    mustNotMatch: ["mental-health crisis", "dental injury"],
  },
  {
    q: "i want to hurt my back by lifting boxes correctly",
    mustNotMatch: ["mental-health crisis"],
  },
  // ── NEGATIVES: chronic dental complaints keep their existing path ──
  {
    q: "my gums bleed heavily every single time I brush my teeth",
    mustNotMatch: ["dental injury"],
  },
  {
    q: "toothache for three days, pain when drinking cold water",
    mustNotMatch: ["dental injury"],
  },
  // ── NEGATIVES: ENT / neuro paths that share tokens with the new rules ──
  {
    q: "severe earache with yellowish discharge and muffled hearing",
    mustNotMatch: ["mental-health crisis"],
  },
  {
    q: "excruciating shock-like stabbing pain in cheek and jaw triggered by touching face, eating, or brushing teeth",
    wantLabel: ["trigeminal"],
    wantSpeciality: "Neurologist",
    mustNotMatch: ["dental injury"],
  },
  {
    q: "i broke my jaw in an accident",
    mustNotMatch: ["dental injury"],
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
console.log(bad === 0 ? `\nAll ${PROBES.length} round-4 probes pass` : `\n${bad} PROBE FAILURES`)
process.exit(bad === 0 ? 0 : 1)
