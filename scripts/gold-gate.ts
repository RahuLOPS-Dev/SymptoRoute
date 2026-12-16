/**
 * gold-gate.ts — the zero-regression deployment gate.
 *
 * Runs the FULL routing cascade via decideRoute() (src/lib/symptom-pipeline.ts
 * — the SAME function /api/symptom/analyze uses, minus the DB-backed
 * correction override which the gate passes no resolution for: it judges the
 * deterministic cascade, not the mutable override layer) over the 20-case
 * gold set in scripts/symptom_cases_20.csv.
 *
 * PASS condition: every case routes to its expected speciality (or an
 * acceptable alternative). ONE failure = gate fails = the candidate model
 * must NOT be deployed. Emergency-marked cases must additionally route via
 * a deterministic safety path (CARDIAC-RULE, RED-FLAG or EMERGENCY-RULE),
 * never the statistical model.
 *
 * Exit code 0 = all pass, 1 = at least one regression.
 *
 * Run:  bun run scripts/gold-gate.ts
 */
import fs from "fs"
import { decideRoute } from "../src/lib/symptom-pipeline"

type Verdict = {
  id: string
  input: string
  path: string
  spec: string
  expected: string
  alt: string
  urgent: boolean
  pass: boolean
  problem?: string
}

// Same tolerant speciality comparison the project has always used (drops
// parentheticals, "specialist"/"surgeon" suffixes, trailing plural "s";
// matches when either side contains the other's stem).
function specOk(spec: string, exp: string, alt: string): boolean {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/\(.*\)/g, "")
      .replace(/\b(specialist|surgeon)\b/g, "")
      .replace(/s$/, "")
      .replace(/\s+/g, " ")
      .trim()
  const s = norm(spec)
  return [exp, alt]
    .filter(Boolean)
    .some((e) => {
      const t = norm(e)
      return t.length > 2 && (s.includes(t) || t.includes(s))
    })
}

// Minimal RFC-4180 CSV row parser (quoted cells may contain commas).
function parseLine(l: string): string[] {
  const out: string[] = []
  let cur = ""
  let q = false
  for (const ch of l) {
    if (ch === '"') q = !q
    else if (ch === "," && !q) {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out
}

function route(text: string): { path: string; spec: string } {
  const d = decideRoute(text)
  switch (d.source) {
    case "cardiac-rule": return { path: "CARDIAC-RULE", spec: d.speciality }
    case "red-flag": return { path: "RED-FLAG", spec: d.speciality }
    case "emergency-rule": return { path: "EMERGENCY-RULE", spec: d.speciality }
    case "model": return { path: "MODEL", spec: d.speciality }
    case "rule": return { path: "RULE", spec: d.speciality }
    case "non-medical": return { path: "NON-MEDICAL", spec: "-" }
    default: return { path: "GP-VAGUE", spec: "General physician" } // vague / rejected
  }
}

function main() {
  const rows = fs
    .readFileSync("scripts/symptom_cases_20.csv", "utf-8")
    .trim()
    .split("\n")
    .slice(1)

  const verdicts: Verdict[] = []
  for (const l of rows) {
    // id,input,expected_speciality,acceptable_alternatives,urgency,system_did,verdict
    const [id, input, exp, alt, urgency] = parseLine(l)
    const { path, spec } = route(input)
    // Only UNCONDITIONAL emergency rows ("EMERGENCY (…)") must route via a
    // deterministic safety path. Conditional wording — "URGENT (EMERGENCY if
    // severe)", "urgent if sudden" — describes escalation advice, not a
    // routing requirement; those rows route via the model by design.
    const urgent = /^EMERGENCY/i.test((urgency ?? "").trim())
    let pass = specOk(spec, exp, alt)
    let problem: string | undefined
    if (!pass) problem = `routed to "${spec}", expected "${exp}${alt ? `" (or "${alt})` : '"'}`
    if (pass && urgent && path !== "CARDIAC-RULE" && path !== "RED-FLAG" && path !== "EMERGENCY-RULE") {
      pass = false
      problem = `emergency case routed via ${path} instead of a safety rule`
    }
    verdicts.push({ id, input, path, spec, expected: exp, alt, urgent, pass, problem })
  }

  const failed = verdicts.filter((v) => !v.pass)
  for (const v of verdicts) {
    const mark = v.pass ? "PASS" : "FAIL"
    console.log(
      `#${v.id.padEnd(2)} ${mark}  ${v.input.slice(0, 46).padEnd(46)} ${v.path.padEnd(11)} ${v.spec.padEnd(24)}${v.problem ? `  ← ${v.problem}` : ""}`
    )
  }
  console.log(
    `\ngold set: ${verdicts.length - failed.length}/${verdicts.length} pass` +
      (failed.length > 0 ? `  —  ${failed.length} REGRESSION(S), DO NOT DEPLOY` : "  —  gate open")
  )

  if (failed.length > 0) process.exit(1)
}

main()
