// Regression: the user's exact 40-case benchmark wordings (10 clinical + 30 edge)
// against the live dev server, with the expected specialist from the report.
type Case = { id: string; text: string; expect?: string }

const CASES: Case[] = [
  { id: "01", text: "Severe crushing chest pain radiating to left arm and jaw, with cold sweat", expect: "Cardiologist" },
  { id: "02", text: "Sudden weakness on right face, slurred speech, can't lift right arm", expect: "Neurologist" },
  { id: "03", text: "Stiff neck, high fever, severe headache, sensitivity to light", expect: "Neurologist" },
  { id: "04", text: "Severe pain in big toe overnight, fiery red, swollen, tender", expect: "Rheumatologist|Orthopedist" },
  { id: "05", text: "Asymmetrical mole on upper back, irregular borders, growing", expect: "Dermatologists" },
  { id: "06", text: "Severe lower right abdominal pain from navel, fever, nausea", expect: "General Surgeon|General physician" },
  { id: "07", text: "Intense burning pain and blistering red rash around right torso", expect: "Dermatologists" },
  { id: "08", text: "Throbbing upper right back and flank pain with blood in urine", expect: "Urologist" },
  { id: "09", text: "Double vision, drooping left eyelid, generalized muscle fatigue", expect: "Neurologist" },
  { id: "10", text: "Hacking cough for over three weeks, blood-tinged sputum, night sweats", expect: "Pulmonologist" },
  { id: "11", text: "Lower back feels like it's burning when bending over", expect: "Orthopedist" },
  { id: "12", text: "Unusually cold and sluggish for the past three weeks", expect: "General physician|Endocrinologist" },
  { id: "13", text: "Weird clicking sound in jaw when chewing food", expect: "Orthopedist" },
  { id: "14", text: "Eyes extremely dry and gritty by end of workday", expect: "Ophthalmologist" },
  { id: "15", text: "Sudden muscle cramps in both calves right as I fall asleep", expect: "Orthopedist" },
  { id: "16", text: "Skin peeling off in small patches around nostrils", expect: "Dermatologists" },
  { id: "17", text: "Swallowed a fish bone an hour ago, throat feels scratched", expect: "ENT Specialist" },
  { id: "18", text: "Right knee locks up completely if sitting cross-legged", expect: "Orthopedist" },
  { id: "19", text: "Dull ache behind right ear that won't go away", expect: "ENT Specialist" },
  { id: "20", text: "Fingers turn white and numb when touching cold water", expect: "Rheumatologist" },
  { id: "21", text: "Small, painless bump right under my tongue", expect: "ENT Specialist" },
  { id: "22", text: "Gums bleed heavily every single time I brush teeth", expect: "Dentist" }, // → Dentist since 2026-11-15 (Psychiatrist/Dentist seeding): gingivitis is dental care, not GP — was "General physician"
  { id: "23", text: "Constant, mild metallic taste in mouth for days", expect: "General physician" },
  { id: "24", text: "Upper right abdomen tender after eating greasy food", expect: "Gastroenterologist" },
  { id: "25", text: "Waking up with dry mouth and mild headache", expect: "General physician" },
  { id: "26", text: "Left heel hurts only when taking first steps in morning", expect: "Orthopedist" },
  { id: "27", text: "Tiny red dot on arm that looks like a small spider web", expect: "Vascular Surgeon" },
  { id: "28", text: "Throat feels tight whenever stressed out at work", expect: "General physician" },
  { id: "29", text: "Passing gas much more frequently and bloated after lunch", expect: "Gastroenterologist" },
  { id: "30", text: "Shoulder clicks when lifting arm above head", expect: "Orthopedist" },
  { id: "31", text: "Strange numbness on outer side of right thigh", expect: "Orthopedist" },
  { id: "32", text: "Eyelids feel heavy and droop slightly by late evening", expect: "Ophthalmologist" },
  { id: "33", text: "Persistent itchy rash right where watch strap sits", expect: "Dermatologists" },
  { id: "34", text: "Left palm has a hard, painless knot under the skin", expect: "Dermatologists|Orthopedist" },
  { id: "35", text: "Bruising very easily on shins without bumping into anything", expect: "General physician" },
  { id: "36", text: "Voice sounds raspy every morning, clears up by noon", expect: "ENT Specialist" },
  { id: "37", text: "Strange fluttering sensation in chest when lying down to sleep", expect: "Cardiologist" },
  { id: "38", text: "Big toe joint is stiff and crunches when rotating foot", expect: "Orthopedist" },
  { id: "39", text: "Tiny, hard white bumps on cheeks that won't pop", expect: "Dermatologists" },
  { id: "40", text: "Ears feel plugged up like on an airplane for days", expect: "ENT Specialist" },
]

interface Row {
  id: string; expect: string; src: string; spec: string
  conf: number; agree: number | null; dz: string; sx: string; sev: string; ok: boolean
}

async function one(c: Case): Promise<Row> {
  const expect = c.expect ?? "-"
  try {
    const r = await fetch("http://localhost:3000/api/symptom/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symptomsText: c.text }),
    })
    const j: any = await r.json()
    const d = j.data ?? {}
    const spec: string = d.final_speciality ?? "?"
    const ok = expect !== "-" && expect.split("|").some((e) => spec.toLowerCase().includes(e.toLowerCase()))
    return {
      id: c.id, expect, src: d.routing_source ?? "?", spec,
      conf: d.confidence_score ?? 0, agree: d.model_agreement ?? null,
      dz: d.predicted_disease ?? "", sx: (d.extracted_symptoms ?? []).join(" + "),
      sev: d.severity ?? "", ok,
    }
  } catch (e: any) {
    return { id: c.id, expect, src: "ERROR", spec: e.message, conf: 0, agree: null, dz: "", sx: "", sev: "", ok: false }
  }
}

async function main() {
  const rows: Row[] = []
  for (const c of CASES) rows.push(await one(c))

  const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n))
  let pass = 0, badges = 0, tokens = 0, zero = 0
  for (const r of rows) {
    if (r.ok) pass++
    const agree = r.agree != null ? ` agree=${r.agree}%` : ""
    if (r.agree != null) badges++
    const nSx = r.sx ? r.sx.split(" + ").length : 0
    if (nSx > 0) tokens += nSx; else zero++
    console.log(
      `${r.ok ? "PASS" : "FAIL"} #${r.id} ${pad(r.src, 11)} -> ${pad(r.spec, 22)} conf=${String(r.conf).padStart(3)}${agree} sev=${pad(r.sev, 8)} dz=${pad(r.dz, 34)}`
    )
    console.log(`        sx: ${r.sx || "(none)"}   [expect ${r.expect}]`)
  }
  console.log(`\n=== SUMMARY: ${pass}/${rows.length} routed to expected specialist ===`)
  console.log(`model-agreement badges: ${badges} | cases with tokens: ${rows.length - zero} | zero-token cases: ${zero} (was 19)`)
}

main()
