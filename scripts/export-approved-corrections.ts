/**
 * export-approved-corrections.ts — retraining data tap.
 *
 * ONLY status="approved" corrections (doctor/admin-verified) are ever
 * exported. Patient feedback that was never reviewed, and rejected rows,
 * physically cannot reach the training file — that is the anti-poisoning
 * contract of the learning loop (see prisma/schema.prisma).
 *
 * Output: scripts/approved-corrections.csv (overwritten each run)
 * Prints the exported row count on the last line:  "APPROVED_COUNT=<n>"
 *
 * Run:  bun run scripts/export-approved-corrections.ts
 */
import fs from "fs"
import path from "path"
import { db } from "../src/lib/db"

function csvCell(v: string | null | undefined): string {
  const s = v ?? ""
  // RFC-4180: quote a cell when it contains a comma, quote, newline or CR.
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

async function main() {
  const rows = await db.correction.findMany({
    where: { status: "approved" },
    orderBy: { reviewedAt: "asc" },
  })

  const header = [
    "symptomsText",
    "extractedSymptoms",
    "predictedDisease",
    "predictedSpeciality",
    "correctedDisease",
    "correctedSpeciality",
    "correctedSeverity",
    "note",
    "source",
    "submittedBy",
    "reviewedBy",
    "approvedAt",
  ]

  const lines = [header.join(",")]
  for (const r of rows) {
    let symptoms: string[] = []
    try {
      const parsed = JSON.parse(r.symptoms)
      if (Array.isArray(parsed)) symptoms = parsed.map(String)
    } catch {
      /* corrupted row → empty symptom list, text is still exported */
    }
    lines.push(
      [
        csvCell(r.symptomsText),
        csvCell(symptoms.join("; ")),
        csvCell(r.predictedDisease),
        csvCell(r.predictedSpeciality),
        csvCell(r.correctedDisease),
        csvCell(r.correctedSpeciality),
        csvCell(r.correctedSeverity),
        csvCell(r.note),
        csvCell(r.source),
        csvCell(r.submittedBy),
        csvCell(r.reviewedBy),
        csvCell(r.reviewedAt ? r.reviewedAt.toISOString() : ""),
      ].join(",")
    )
  }

  const out = path.join(process.cwd(), "scripts", "approved-corrections.csv")
  fs.writeFileSync(out, lines.join("\n") + "\n", "utf-8")
  console.log(`exported ${rows.length} approved correction(s) → scripts/approved-corrections.csv`)
  console.log(`APPROVED_COUNT=${rows.length}`)
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
