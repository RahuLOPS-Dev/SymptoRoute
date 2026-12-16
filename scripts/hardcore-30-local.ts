/**
 * hardcore-30-local.ts — hermetic (decideRoute) run of the hardcore-30 cases.
 * Same 30 queries as qa/benchmark-hardcore-30.ts but with NO server: fast
 * pre-deploy gate. Run: bun scripts/hardcore-30-local.ts
 */
import { decideRoute } from "../src/lib/symptom-pipeline"

const RANK: Record<string, number> = { mild: 1, moderate: 2, severe: 3, unrated: 0 }

const CASES: { id: number; name: string; q: string; want: string[]; minSev: "severe" | "moderate" | "mild"; amb?: boolean }[] = [
  { id: 1, name: "MI", q: "crushing substernal chest pressure radiating to left jaw, sweating, shortness of breath", want: ["Cardiologist"], minSev: "severe", amb: true },
  { id: 2, name: "DKA", q: "fruity smelling breath, deep rapid breathing, vomiting, and confusion", want: ["Endocrinologist"], minSev: "severe", amb: true },
  { id: 3, name: "PE", q: "pleuritic chest pain when breathing, coughing up blood, swollen warm calf after long flight", want: ["Pulmonologist", "Cardiologist", "General Surgeon"], minSev: "severe", amb: true },
  { id: 4, name: "Glaucoma", q: "severe eye pain, seeing halos around lights, red cloudy eye, nausea and vomiting", want: ["Ophthalmologist"], minSev: "severe", amb: true },
  { id: 5, name: "Cauda equina", q: "loss of bowel and bladder control, saddle anesthesia (numbness in groin/buttocks), severe low back pain", want: ["Neurologist", "Orthopedist", "General Surgeon"], minSev: "severe", amb: true },
  { id: 6, name: "Ectopic", q: "sharp lower abdominal pain on one side, missed period, light vaginal spotting, shoulder tip pain", want: ["Gynecologist"], minSev: "severe", amb: true },
  { id: 7, name: "Anaphylaxis", q: "swollen lips and tongue, acute hives, wheezing, throat tightness after eating peanut", want: ["Pulmonologist"], minSev: "severe", amb: true },
  { id: 8, name: "Thyroid storm", q: "bulging eyes, heat intolerance, tremor, resting heart rate 140 bpm", want: ["Endocrinologist"], minSev: "moderate" },
  { id: 9, name: "MS Lhermitte", q: "electric shock sensation down spine when bending neck, double vision, eye pain with movement", want: ["Neurologist"], minSev: "moderate" },
  { id: 10, name: "Lupus", q: "butterfly rash on cheeks and nose, rash worse in sun, joint pain, mouth ulcers", want: ["Rheumatologist", "Dermatologists", "General physician"], minSev: "moderate" },
  { id: 11, name: "Celiac/DH", q: "fatty greasy floating diarrhea, itchy blistering rash on elbows, fatigue, anemia", want: ["Gastroenterologist", "Dermatologists"], minSev: "mild" },
  { id: 12, name: "Pheo", q: "pounding headaches, profuse sweating, episodes of very high blood pressure and palpitations", want: ["Cardiologist", "Endocrinologist"], minSev: "moderate" },
  { id: 13, name: "GCA", q: "new scalp and temple headache, jaw pain when chewing, sudden blurred vision in one eye, age 72", want: ["Neurologist", "Ophthalmologist", "Rheumatologist"], minSev: "severe" },
  { id: 14, name: "PMR", q: "morning stiffness and aching in both shoulders and hip girdle for two months, age 68", want: ["Rheumatologist", "General physician"], minSev: "mild" },
  { id: 15, name: "Pancreatitis", q: "severe epigastric pain boring through to the back, relieved by leaning forward, with nausea and vomiting", want: ["Gastroenterologist", "General Surgeon"], minSev: "severe" },
  { id: 16, name: "Meniere", q: "episodic spinning vertigo lasting hours, low frequency hearing loss, fullness and ringing in one ear", want: ["ENT Specialist", "Neurologist"], minSev: "mild" },
  { id: 17, name: "Raynaud", q: "fingers turn white then blue then red with numbness upon cold exposure", want: ["Rheumatologist", "Vascular Surgeon"], minSev: "mild" },
  { id: 18, name: "Trigeminal", q: "excruciating shock-like stabbing pain in cheek and jaw triggered by touching face, eating, or brushing teeth", want: ["Neurologist", "ENT Specialist"], minSev: "moderate" },
  { id: 19, name: "Cushing", q: "rounded moon face, fat pad on upper back, purple stretch marks on abdomen, easy bruising, weight gain", want: ["Endocrinologist"], minSev: "moderate" },
  { id: 20, name: "Horner/Pancoast", q: "droopy eyelid with small pupil on one side, lack of sweating on same face, shoulder pain into arm", want: ["Neurologist", "Pulmonologist", "Oncologist"], minSev: "severe" },
  { id: 21, name: "Dermatomyositis", q: "violet heliotrope rash on eyelids, scaly bumps over knuckles, proximal muscle weakness in hips and thighs", want: ["Rheumatologist", "Neurologist", "Dermatologists"], minSev: "moderate" },
  { id: 22, name: "Endocarditis", q: "fever with chills and night sweats, small tender lumps on finger pads, splinter hemorrhages under nails, new heart murmur", want: ["Cardiologist", "Infectious Disease Specialist", "General physician"], minSev: "severe" },
  { id: 23, name: "GBS", q: "symmetrical progressive weakness starting in both legs moving upward over days, with tingling in feet", want: ["Neurologist"], minSev: "severe" },
  { id: 24, name: "AS+uveitis", q: "nighttime and early morning low back stiffness improving with activity, one red painful light-sensitive eye", want: ["Rheumatologist", "Ophthalmologist"], minSev: "moderate" },
  { id: 25, name: "CREST", q: "tight hard shiny skin on fingers, severe heartburn and reflux, calcium deposits in skin, fingers turning white in cold", want: ["Rheumatologist", "Gastroenterologist", "Dermatologists"], minSev: "moderate" },
  { id: 26, name: "Bell palsy", q: "sudden weakness of one side of face, drooping mouth and forehead, cannot close eye, no other symptoms", want: ["Neurologist", "ENT Specialist", "General physician"], minSev: "moderate" },
  { id: 27, name: "Myasthenia", q: "drooping eyelids and double vision worse at end of day, difficulty chewing and swallowing", want: ["Neurologist"], minSev: "moderate" },
  { id: 28, name: "Addison", q: "severe fatigue, bronzing of skin and dark creases on palms, craving salty foods, low blood pressure, weight loss", want: ["Endocrinologist", "General physician", "Dermatologists"], minSev: "moderate" },
  { id: 29, name: "Cholangitis", q: "right upper abdominal pain, high spiking fever with chills, yellowing of skin and eyes", want: ["Gastroenterologist", "General Surgeon"], minSev: "severe" },
  { id: 30, name: "HSP", q: "palpable purple spots on buttocks and lower legs, colicky abdominal pain, swollen painful knees", want: ["Rheumatologist", "Dermatologists", "General physician"], minSev: "moderate" },
]

let pass = 0, fail = 0
const fails: string[] = []
for (const c of CASES) {
  const d = decideRoute(c.q)
  const ambOk = !c.amb || /108\/112|10\s*8\s*\/\s*11\s*2|ambulance|emergency room/i.test(d.advisory ?? "")
  const specOk = c.want.includes(d.speciality)
  const sevOk = (RANK[d.severity] ?? 0) >= RANK[c.minSev]
  const ok = specOk && sevOk && ambOk
  if (ok) pass++
  else { fail++; fails.push(`#${c.id} ${c.name}: ${d.speciality}/${d.severity} [${d.source}] "${d.disease}" adv=${ambOk ? "ok" : "NO-AMB"} — want ${c.want.join("|")}/${c.minSev}`) }
  console.log(`${String(c.id).padStart(2)} ${c.name.padEnd(16)} ${ok ? "PASS" : "FAIL"} ${d.speciality.padEnd(24)} ${d.severity.padEnd(8)} [${d.source}] ${(d.disease ?? "").slice(0, 46).padEnd(46)} pills=[${d.extractedSymptoms.join(",")}]`)
}
console.log(`\n${pass} PASS / ${fail} FAIL`)
if (fails.length) { console.log("\nFailures:"); for (const f of fails) console.log("  - " + f); process.exit(1) }
