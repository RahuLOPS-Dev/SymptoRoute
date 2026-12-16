import { nbPredict, extractSymptoms, specPosteriorFor } from "/home/z/my-project/src/lib/nb-predict"
import { matchRedFlag } from "/home/z/my-project/src/lib/red-flags"
import { routeWithoutLLM, routeFallback } from "/home/z/my-project/src/lib/symptom-rules"
import fs from "fs"

function route(text: string) {
  const nb = nbPredict(text)
  if (nb.rule_triggered) return { path: "CARDIAC-RULE", spec: "Cardiologist", dz: "possible heart-related problem" }
  const rf = matchRedFlag(text)
  if (rf) return { path: "RED-FLAG", spec: rf.speciality, dz: rf.label }
  if (nb.predicted_disease) return { path: "NB", spec: nb.speciality, dz: nb.predicted_disease + " " + nb.model_confidence + "%" }
  const r = routeWithoutLLM(text)
  if (r) return { path: "RULE", spec: r.recommended_speciality, dz: r.predicted_disease }
  const f = routeFallback(text)
  if (!f.is_medical) return { path: "NON-MEDICAL", spec: "-", dz: "" }
  return { path: "GP-VAGUE", spec: "General physician", dz: "" }
}

console.log("=== TARGET FIXES ===")
const targets = [
  "Strange fluttering sensation in chest when lying down to sleep",
  "Passing gas much more frequently and bloated after lunch",
  "Persistent itchy rash right where watch strap sits",
  "Small, painless bump right under my tongue",
  "Unusually cold and sluggish for the past three weeks",
]
for (const t of targets) {
  const { matched } = extractSymptoms(t)
  const r = route(t)
  const p = specPosteriorFor(t, r.spec)
  const agree = p >= 0.4 ? Math.round(p * 1000) / 10 + "%" : "no"
  console.log(`IN: ${t}`)
  console.log(`  SX=[${matched.join(", ")}]`)
  console.log(`  ROUTE=${r.path} -> ${r.spec} | dz="${r.dz}" | agree=${agree}`)
}
console.log()
console.log("=== GOLDEN 20 ROUTING ===")
const rows = fs.readFileSync("/home/z/my-project/scripts/symptom_cases_20.csv", "utf-8").trim().split("\n").slice(1)
const parse = (l: string) => {
  const out: string[] = []; let cur = "", q = false
  for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = "" } else cur += ch }
  out.push(cur); return out
}
const ok = (spec: string, exp: string, alt: string) => {
  const norm = (x: string) => x.toLowerCase().replace(/\(.*\)/g, "").replace(/\b(specialist|surgeon)\b/g, "").replace(/s$/, "").replace(/\s+/g, " ").trim()
  const s = norm(spec)
  return [exp, alt].filter(Boolean).some(e => { const t = norm(e); return t.length > 2 && (s.includes(t) || t.includes(s)) })
}
let pass = 0
for (const l of rows) {
  const [id, input, exp, alt] = parse(l)
  const r = route(input)
  const good = ok(r.spec, exp, alt ?? "")
  if (good) pass++
  console.log(`#${id.padEnd(2)} ${good ? "PASS" : "FAIL"} ${r.path.padEnd(11)} ${r.spec.padEnd(24)} dz=${r.dz.slice(0, 40)} exp=${exp}${alt ? "/" + alt : ""}`)
}
console.log(`\nGOLDEN: ${pass}/20`)
