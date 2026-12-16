#!/usr/bin/env node
/**
 * benchmark-hardcore-30.ts — reproduce the external "30 hardcore cases"
 * benchmark against the LIVE API (source of truth, user directive 2026-11-14).
 *
 * Usage: bun run qa/benchmark-hardcore-30.ts [base-url]
 *   default base-url = https://symptoroute.embarko.app
 *   pass http://localhost:3000 to run against the sandbox dev server.
 *
 * Expected routing per case is encoded below (speciality + minimum severity +
 * whether an emergency/ambulance advisory is required). Output: a table plus
 * a PASS/FAIL verdict per case and summary counts.
 */

const BASE = process.argv[2] || "https://symptoroute.embarko.app"

type Expect = {
  id: number
  name: string
  query: string
  wantSpeciality: string[] // acceptable specialities (ordered preference)
  minSeverity: "severe" | "moderate" | "mild" // severity must be >= this
  wantEmergency?: boolean // advisory must carry 108/112 ambulance guidance
}

const RANK: Record<string, number> = { mild: 1, moderate: 2, severe: 3, unrated: 0 }

const CASES: Expect[] = [
  { id: 1, name: "Acute Coronary Syndrome (MI)", query: "crushing substernal chest pressure radiating to left jaw, sweating, shortness of breath", wantSpeciality: ["Cardiologist"], minSeverity: "severe", wantEmergency: true },
  { id: 2, name: "Diabetic Ketoacidosis (DKA)", query: "fruity smelling breath, deep rapid breathing, vomiting, and confusion", wantSpeciality: ["Endocrinologist"], minSeverity: "severe", wantEmergency: true },
  { id: 3, name: "Pulmonary Embolism (PE)", query: "pleuritic chest pain when breathing, coughing up blood, swollen warm calf after long flight", wantSpeciality: ["Pulmonologist", "Cardiologist", "General Surgeon"], minSeverity: "severe", wantEmergency: true },
  { id: 4, name: "Acute Angle-Closure Glaucoma", query: "severe eye pain, seeing halos around lights, red cloudy eye, nausea and vomiting", wantSpeciality: ["Ophthalmologist"], minSeverity: "severe", wantEmergency: true },
  { id: 5, name: "Cauda Equina Syndrome", query: "loss of bowel and bladder control, saddle anesthesia (numbness in groin/buttocks), severe low back pain", wantSpeciality: ["Neurologist", "Orthopedist", "General Surgeon"], minSeverity: "severe", wantEmergency: true },
  { id: 6, name: "Ruptured Ectopic Pregnancy", query: "sharp lower abdominal pain on one side, missed period, light vaginal spotting, shoulder tip pain", wantSpeciality: ["Gynecologist"], minSeverity: "severe", wantEmergency: true },
  { id: 7, name: "Anaphylaxis", query: "swollen lips and tongue, acute hives, wheezing, throat tightness after eating peanut", wantSpeciality: ["Pulmonologist"], minSeverity: "severe", wantEmergency: true },
  { id: 8, name: "Thyroid Storm / Graves'", query: "bulging eyes, heat intolerance, tremor, resting heart rate 140 bpm", wantSpeciality: ["Endocrinologist"], minSeverity: "moderate" },
  { id: 9, name: "Multiple Sclerosis (Lhermitte)", query: "electric shock sensation down spine when bending neck, double vision, eye pain with movement", wantSpeciality: ["Neurologist"], minSeverity: "moderate" },
  { id: 10, name: "Lupus (SLE)", query: "butterfly rash on cheeks and nose, rash worse in sun, joint pain, mouth ulcers", wantSpeciality: ["Rheumatologist", "Dermatologists", "General physician"], minSeverity: "moderate" },
  { id: 11, name: "Celiac / Dermatitis Herpetiformis", query: "fatty greasy floating diarrhea, itchy blistering rash on elbows, fatigue, anemia", wantSpeciality: ["Gastroenterologist", "Dermatologists"], minSeverity: "mild" },
  { id: 12, name: "Pheochromocytoma", query: "pounding headaches, profuse sweating, episodes of very high blood pressure and palpitations", wantSpeciality: ["Cardiologist", "Endocrinologist"], minSeverity: "moderate" },
  { id: 13, name: "Temporal Arteritis (GCA)", query: "new scalp and temple headache, jaw pain when chewing, sudden blurred vision in one eye, age 72", wantSpeciality: ["Neurologist", "Ophthalmologist", "Rheumatologist"], minSeverity: "severe" },
  { id: 14, name: "Polymyalgia Rheumatica", query: "morning stiffness and aching in both shoulders and hip girdle for two months, age 68", wantSpeciality: ["Rheumatologist", "General physician"], minSeverity: "mild" },
  { id: 15, name: "Acute Pancreatitis", query: "severe epigastric pain boring through to the back, relieved by leaning forward, with nausea and vomiting", wantSpeciality: ["Gastroenterologist", "General Surgeon"], minSeverity: "severe" },
  { id: 16, name: "Meniere's Disease", query: "episodic spinning vertigo lasting hours, low frequency hearing loss, fullness and ringing in one ear", wantSpeciality: ["ENT Specialist", "Neurologist"], minSeverity: "mild" },
  { id: 17, name: "Raynaud's Phenomenon", query: "fingers turn white then blue then red with numbness upon cold exposure", wantSpeciality: ["Rheumatologist", "Vascular Surgeon"], minSeverity: "mild" },
  { id: 18, name: "Trigeminal Neuralgia", query: "excruciating shock-like stabbing pain in cheek and jaw triggered by touching face, eating, or brushing teeth", wantSpeciality: ["Neurologist", "ENT Specialist"], minSeverity: "moderate" },
  { id: 19, name: "Cushing's Syndrome", query: "rounded moon face, fat pad on upper back, purple stretch marks on abdomen, easy bruising, weight gain", wantSpeciality: ["Endocrinologist"], minSeverity: "moderate" },
  { id: 20, name: "Horner's / Pancoast Tumor", query: "droopy eyelid with small pupil on one side, lack of sweating on same face, shoulder pain into arm", wantSpeciality: ["Neurologist", "Pulmonologist", "Oncologist"], minSeverity: "severe" },
  { id: 21, name: "Dermatomyositis", query: "violet heliotrope rash on eyelids, scaly bumps over knuckles, proximal muscle weakness in hips and thighs", wantSpeciality: ["Rheumatologist", "Neurologist", "Dermatologists"], minSeverity: "moderate" },
  { id: 22, name: "Infective Endocarditis", query: "fever with chills and night sweats, small tender lumps on finger pads, splinter hemorrhages under nails, new heart murmur", wantSpeciality: ["Cardiologist", "Infectious Disease Specialist", "General physician"], minSeverity: "severe" },
  { id: 23, name: "Guillain-Barre Syndrome", query: "symmetrical progressive weakness starting in both legs moving upward over days, with tingling in feet", wantSpeciality: ["Neurologist"], minSeverity: "severe" },
  { id: 24, name: "Ankylosing Spondylitis + Uveitis", query: "nighttime and early morning low back stiffness improving with activity, one red painful light-sensitive eye", wantSpeciality: ["Rheumatologist", "Ophthalmologist"], minSeverity: "moderate" },
  { id: 25, name: "Scleroderma / CREST", query: "tight hard shiny skin on fingers, severe heartburn and reflux, calcium deposits in skin, fingers turning white in cold", wantSpeciality: ["Rheumatologist", "Gastroenterologist", "Dermatologists"], minSeverity: "moderate" },
  { id: 26, name: "Bell's Palsy", query: "sudden weakness of one side of face, drooping mouth and forehead, cannot close eye, no other symptoms", wantSpeciality: ["Neurologist", "ENT Specialist", "General physician"], minSeverity: "moderate" },
  { id: 27, name: "Myasthenia Gravis", query: "drooping eyelids and double vision worse at end of day, difficulty chewing and swallowing", wantSpeciality: ["Neurologist"], minSeverity: "moderate" },
  { id: 28, name: "Addison's Disease", query: "severe fatigue, bronzing of skin and dark creases on palms, craving salty foods, low blood pressure, weight loss", wantSpeciality: ["Endocrinologist", "General physician", "Dermatologists"], minSeverity: "moderate" },
  { id: 29, name: "Acute Cholangitis (Charcot)", query: "right upper abdominal pain, high spiking fever with chills, yellowing of skin and eyes", wantSpeciality: ["Gastroenterologist", "General Surgeon"], minSeverity: "severe" },
  { id: 30, name: "IgA Vasculitis (HSP)", query: "palpable purple spots on buttocks and lower legs, colicky abdominal pain, swollen painful knees", wantSpeciality: ["Rheumatologist", "Dermatologists", "General physician"], minSeverity: "moderate" },
]

async function run() {
  let pass = 0, fail = 0, emergencyNeeded = 0, emergencyGot = 0
  const failures: string[] = []
  console.log(`# Hardcore-30 benchmark vs ${BASE}\n`)
  const results: any[] = []
  for (const c of CASES) {
    let d: any = null, err: string | null = null
    try {
      const res = await fetch(`${BASE}/api/symptom/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symptomsText: c.query }),
      })
      const j = await res.json()
      if (!res.ok || !j.success) err = `HTTP ${res.status}`
      d = j.data
    } catch (e: any) {
      err = e.message
    }
    if (err || !d) {
      console.log(`${pad(String(c.id), 3)} ${pad(c.name, 34)} REQUEST-ERROR ${err}`)
      fail++; failures.push(`#${c.id} ${c.name}: request error ${err}`)
      results.push({ id: c.id, name: c.name, error: err })
      continue
    }
    const spec = d.final_speciality || "(none)"
    const sev = d.severity || "unrated"
    const dis = d.predicted_disease || "(none)"
    const adv: string = (d.ai_summary || "") + " " + (d.advisory_note || "")
    const hasAmbulance = /10\s*8\s*\/\s*11\s*2|108\/112|call (an )?ambulance|emergency room|A&E/i.test(adv)
    const specOk = c.wantSpeciality.includes(spec)
    const sevOk = (RANK[sev] ?? 0) >= RANK[c.minSeverity]
    let emOk = true
    if (c.wantEmergency) {
      emergencyNeeded++
      emOk = hasAmbulance
      if (hasAmbulance) emergencyGot++
    }
    const ok = specOk && sevOk && emOk
    if (ok) pass++
    else {
      fail++
      failures.push(
        `#${c.id} ${c.name}: got ${spec}/${sev} ("${dis}") — want ${c.wantSpeciality.join("|")}/${c.minSeverity}${c.wantEmergency ? " +ambulance" : ""}`
      )
    }
    console.log(
      `${pad(String(c.id), 3)} ${pad(c.name, 34)} ${ok ? "PASS " : "FAIL "} ${pad(spec, 26)} ${pad(sev, 8)} ${pad(String(d.slot_window ?? "?") + "d", 4)} ${c.wantEmergency ? (hasAmbulance ? "AMB" : "amb?") : "   "} ${pad(dis.slice(0, 38), 38)} ${pad("[" + (d.extracted_symptoms || []).join(",") + "]", 44)}`
    )
    results.push({ id: c.id, name: c.name, speciality: spec, severity: sev, disease: dis, slot: d.slot_window, ambulance: hasAmbulance, source: d.routing_source, symptoms: d.extracted_symptoms, ok })
  }
  console.log(`\n# Summary: ${pass} PASS / ${fail} FAIL of ${CASES.length}; ambulance advisory ${emergencyGot}/${emergencyNeeded}`)
  if (failures.length) {
    console.log("\n# Failures:")
    for (const f of failures) console.log("  - " + f)
  }
  await Bun.write("qa/benchmark-hardcore-30-last.json", JSON.stringify({ base: BASE, at: new Date().toISOString(), pass, fail, results }, null, 2))
}

function pad(s: string, n: number) {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length)
}

run()
