/**
 * gemini-30-repro.ts — reproduction + regression harness for the 30-case
 * external stress test (Gemini browser-agent report, 2026-11-13).
 *
 * Runs the EXACT decideRoute() cascade (same function the API route uses)
 * on all 30 reported inputs and prints extracted symptoms, routing layer,
 * speciality, severity and confidence — before/after comparison.
 *
 * Usage: bun scripts/gemini-30-repro.ts
 */
import { decideRoute } from "/home/z/my-project/src/lib/symptom-pipeline"

type Case = { id: number; input: string; want: string; alt?: string; wantSev?: "severe" | "moderate" | "mild" }

// The 30 reported cases. `want` = clinically correct speciality target
// (the fix goal), `wantSev` where the report flagged acuity.
const CASES: Case[] = [
  { id: 1, input: "sudden blurry vision in left eye and numbness in right arm", want: "Neurologist", wantSev: "severe" },            // stroke/TIA — was mild!
  { id: 2, input: "persistent dry cough, shortness of breath, fatigue for 2 weeks", want: "Pulmonologist" },                          // already correct
  { id: 3, input: "severe burning pain when urinating and cloudy urine", want: "Urologist" },                                          // UTI — was GP
  { id: 4, input: "excruciating lower back pain radiating down right leg", want: "Orthopedist" },                                      // sciatica — was GP
  { id: 5, input: "painful red rash with blisters in a band on my torso", want: "Dermatologists" },                                    // already correct
  { id: 6, input: "swollen painful big toe, very hot to touch", want: "Rheumatologist", alt: "Orthopedist" },                          // gout
  { id: 7, input: "intense throbbing headache on one side with nausea, photophobia", want: "Neurologist" },                            // migraine — was GP
  { id: 8, input: "stomach cramps, watery diarrhea, low fever after street food", want: "General physician" },                         // already correct
  { id: 9, input: "unexplained weight loss, excessive thirst, frequent urination", want: "Endocrinologist" },                          // already correct
  { id: 10, input: "yellowish skin and eyes, dark urine, and pale stools", want: "Gastroenterologist" },                               // jaundice — was GP
  { id: 11, input: "constant ringing in ears and dizziness when standing up", want: "ENT Specialist" },                                // already correct
  { id: 12, input: "stiff swollen finger joints worse in morning", want: "Rheumatologist", alt: "Orthopedist" },                       // RA
  { id: 13, input: "severe itching all over body at night with tiny red bumps", want: "Dermatologists" },                             // already correct
  { id: 14, input: "chest tightness and wheezing when exercising or in cold air", want: "Pulmonologist" },                             // already correct
  { id: 15, input: "sharp pain in lower right abdomen, nausea, slight fever", want: "General Surgeon", alt: "Gastroenterologist", wantSev: "severe" }, // appendicitis — was GP 3-day!
  { id: 16, input: "difficulty swallowing, food stuck in throat", want: "Gastroenterologist" },                                        // already correct
  { id: 17, input: "cold sensitivity, extreme fatigue, dry skin, and unexpected weight gain", want: "Endocrinologist" },              // hypothyroid — was Cardiologist!
  { id: 18, input: "painless lump in the neck that has been growing slowly", want: "ENT Specialist", alt: "General physician" },      // neck lump — was Orthopedist!
  { id: 19, input: "severe earache with yellowish discharge and muffled hearing", want: "ENT Specialist" },                            // already correct
  { id: 20, input: "frequent heartburn and sour liquid regurgitation", want: "Gastroenterologist" },                                   // already correct
  { id: 21, input: "red, watery, itchy eyes with crusty eyelashes in morning", want: "Ophthalmologist" },                             // conjunctivitis — was Dermatologists!
  { id: 22, input: "sudden severe testicular pain and swelling", want: "Urologist", wantSev: "severe" },                               // torsion — was GP mild!
  { id: 23, input: "tremors in hand at rest and slowness of movement", want: "Neurologist" },                                          // parkinsonism — was GP
  { id: 24, input: "bruising easily and tiny purple spots under skin", want: "General physician", alt: "Hematologist" },              // already correct-ish
  { id: 25, input: "pain in calf muscle while walking that stops when resting", want: "Vascular Surgeon" },                           // claudication — was GP
  { id: 26, input: "bloody nose that won't stop bleeding after 20 minutes", want: "General physician", wantSev: "severe" },            // already correct
  { id: 27, input: "severe mood swings, sleeplessness, racing thoughts, depression", want: "Psychiatrist", alt: "General physician" }, // bipolar-type presentation → Psychiatrist (seeded 2026-11-15; was GP only because no Psychiatrist existed)
  { id: 28, input: "chronic nasal congestion, facial pressure around eyes and forehead", want: "ENT Specialist" },                     // sinusitis — was GP
  { id: 29, input: "irregular menstrual periods, heavy bleeding, pelvic cramps", want: "Gynecologist" },                               // menorrhagia — was GP!
  { id: 30, input: "hair thinning, brittle nails, pale inner eyelids", want: "General physician" },                                    // anemia — was GP (0 sx)
]

function norm(x: string): string {
  return x
    .toLowerCase()
    .replace(/\(.*\)/g, "")
    .replace(/\b(specialist|surgeon|physician)\b/g, "")
    .replace(/s$/, "")
    .replace(/\s+/g, " ")
    .trim()
}
function specOk(got: string, want: string, alt?: string): boolean {
  const g = norm(got)
  return [want, alt].filter(Boolean).some((e) => {
    const t = norm(e)
    return t.length > 2 && (g.includes(t) || t.includes(g))
  })
}

let pass = 0, sevPass = 0, sevTotal = 0
const failures: string[] = []
for (const c of CASES) {
  const d = decideRoute(c.input)
  const good = specOk(d.speciality, c.want, c.alt)
  if (good) pass++
  const sevNote = c.wantSev ? (d.severity === c.wantSev ? "ok" : `WANT ${c.wantSev}`) : ""
  if (c.wantSev) { sevTotal++; if (d.severity === c.wantSev) sevPass++ }
  if (!good || (c.wantSev && d.severity !== c.wantSev)) {
    failures.push(`#${c.id} ${c.input.slice(0, 50)}`)
  }
  const conf = d.source === "model" ? ` ${d.confidence}%` : ""
  console.log(
    `#${String(c.id).padStart(2)} ${good ? "PASS" : "FAIL"} [${d.source.padEnd(17)}] ${d.speciality.padEnd(28)} ${d.severity.padEnd(8)}${conf.padEnd(7)} sx=${d.extractedSymptoms.length} ${sevNote}`
  )
  if (!good) {
    console.log(`      sx=[${d.extractedSymptoms.join(", ") || "none"}]`)
    console.log(`      dz="${d.disease ?? ""}" got=${d.speciality} want=${c.want}${c.alt ? "/" + c.alt : ""}`)
  }
}
console.log(`\nROUTING: ${pass}/30   ACUITY: ${sevPass}/${sevTotal}`)
if (failures.length) console.log("FAILURES: " + failures.join(" | "))
