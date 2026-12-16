/**
 * false-positive probes for the hardcore-30 rules (2026-11-14). Each probe is
 * a BENIGN or non-matching presentation that must NOT trigger the new
 * critical/specialty rules. Run: bun scripts/hardcore-fp-probes.ts
 */
import { matchRedFlag } from "../src/lib/red-flags"

const PROBES: { q: string; mustNotMatch: string[] }[] = [
  { q: "yellow phlegm when I cough and a runny nose", mustNotMatch: ["jaundice"] },
  { q: "itchy throat and watery eyes from pollen in spring", mustNotMatch: ["anaphylaxis"] },
  { q: "swollen eyelids and itchy eyes in the morning", mustNotMatch: ["anaphylaxis"] },
  { q: "I twisted my ankle yesterday, it is swollen and warm, and I have chest congestion", mustNotMatch: ["pulmonary embolism"] },
  { q: "my baby has a heat rash with little bumps", mustNotMatch: ["anaphylaxis"] },
  { q: "eye pain after reading for hours, no other problems", mustNotMatch: ["glaucoma"] },
  { q: "cannot hold my urine when I laugh, mild backache from gardening", mustNotMatch: ["cauda equina"] },
  { q: "my period is late and I feel bloated", mustNotMatch: ["ectopic"] },
  { q: "mild knee pain going down stairs, worse each week", mustNotMatch: ["Guillain"] },
  { q: "jaw clicks when I chew gum", mustNotMatch: ["temporal arteritis"] },
  { q: "heartburn after spicy food with some back discomfort", mustNotMatch: ["pancreatitis"] },
  { q: "sweating a lot at the gym and feeling tired after", mustNotMatch: ["Graves", "thyroid"] },
  { q: "skin tanning darker after a beach holiday and feeling tired", mustNotMatch: ["Addison", "adrenal"] },
  { q: "swollen legs after standing all day at work", mustNotMatch: ["pulmonary embolism"] },
  { q: "purple bruise on my hip after I fell, mild tummy ache", mustNotMatch: ["vasculitis"] },
  { q: "stretch marks on my belly from losing weight", mustNotMatch: ["Cushing"] },
  { q: "rash on my arm from a new watch strap", mustNotMatch: ["lupus"] },
  { q: "spinning feeling after riding a merry-go-round", mustNotMatch: ["inner-ear", "Ménière"] },
  { q: "foot pain when walking long distances", mustNotMatch: ["Guillain", "claudication-route-fire"] },
]

let bad = 0
for (const p of PROBES) {
  const rf = matchRedFlag(p.q)
  const hit = rf ? rf.label : "(none)"
  const violated = p.mustNotMatch.filter((m) => rf && rf.label.toLowerCase().includes(m.toLowerCase()))
  if (violated.length) {
    bad++
    console.log(`FP!! "${p.q}" -> ${hit} (must not match: ${violated.join(",")})`)
  } else {
    console.log(`ok   "${p.q}" -> ${hit}`)
  }
}
console.log(bad === 0 ? `\nAll ${PROBES.length} probes clean` : `\n${bad} FALSE POSITIVES`)
process.exit(bad === 0 ? 0 : 1)
