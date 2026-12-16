import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin, getDoctorFromRequest } from "@/lib/auth"
import { toCorrectionDTO, isCorrectableSpeciality, isSeverity, invalidateCorrectionCache } from "@/lib/corrections"

// Seeded doctor names already carry the "Dr." honorific — only add it when
// missing, so audit strings never read "Dr. Dr. …".
function doctorLabel(name: string): string {
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`
}

/**
 * GET /api/corrections?status=pending|approved|rejected|all
 *
 * The review queue. Auth: doctor OR admin (both are clinical authorities —
 * patients never see the queue). Returns newest first, capped at 200 rows.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url)
    const status = url.searchParams.get("status") ?? "pending"

    const admin = await requireAdmin(req)
    const doctor = admin ? null : await getDoctorFromRequest(req)
    if (!admin && !doctor) {
      return NextResponse.json(
        { success: false, message: "Doctor or admin session required." },
        { status: 401 }
      )
    }

    const where =
      status === "all" || status === "approved" || status === "rejected" || status === "pending"
        ? status === "all"
          ? {}
          : { status }
        : { status: "pending" }

    const rows = await db.correction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
    })

    const counts = await db.correction.groupBy({ by: ["status"], _count: { _all: true } })
    const tally = { pending: 0, approved: 0, rejected: 0 } as Record<string, number>
    for (const c of counts) tally[c.status] = c._count._all

    return NextResponse.json({
      success: true,
      corrections: rows.map(toCorrectionDTO),
      tally,
    })
  } catch (e) {
    console.error("[corrections GET] error:", e)
    return NextResponse.json({ success: false, message: "Could not load corrections." }, { status: 500 })
  }
}

/**
 * POST /api/corrections — a DOCTOR (or admin) files a correction directly.
 *
 * This is the STRONG signal: a clinician recording "this presentation is
 * actually X → speciality Y". Still queued for review:
 *   • doctor submissions → "pending" until an admin approves
 *     (a clinician never approves their own submission)
 *   • admin submissions  → auto-approved (admin is the designated trust
 *     root of the review chain) and effective in the override layer at once
 *
 * Body:
 *   {
 *     symptomsText:        string   (required)
 *     symptoms:            string[] (optional — extracted symptoms)
 *     predictedDisease:    string | null (what the system said, if anything)
 *     predictedSpeciality: string
 *     correctedSpeciality: string   (required — one of the 18 seeded)
 *     correctedDisease?:   string
 *     correctedSeverity?:  "mild" | "moderate" | "severe"
 *     note?:               string
 *   }
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    if (!body) {
      return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 })
    }

    const admin = await requireAdmin(req)
    const doctor = admin ? null : await getDoctorFromRequest(req)
    if (!admin && !doctor) {
      return NextResponse.json(
        { success: false, message: "Doctor or admin session required." },
        { status: 401 }
      )
    }

    const symptomsText = String(body.symptomsText ?? "").trim()
    if (!symptomsText || symptomsText.length > 1000) {
      return NextResponse.json(
        { success: false, message: "The symptom description is required." },
        { status: 400 }
      )
    }

    const correctedSpeciality = String(body.correctedSpeciality ?? "").trim()
    if (!isCorrectableSpeciality(correctedSpeciality)) {
      return NextResponse.json(
        { success: false, message: "A valid corrected speciality is required." },
        { status: 400 }
      )
    }

    const correctedSeverity = String(body.correctedSeverity ?? "moderate")
    if (!isSeverity(correctedSeverity)) {
      return NextResponse.json(
        { success: false, message: "Severity must be mild, moderate or severe." },
        { status: 400 }
      )
    }

    const symptoms = Array.isArray(body.symptoms)
      ? body.symptoms.slice(0, 40).map((s: unknown) => String(s).slice(0, 80)).filter(Boolean)
      : []
    const predictedSpeciality = String(body.predictedSpeciality ?? "").slice(0, 60)
    const predictedDisease = body.predictedDisease ? String(body.predictedDisease).slice(0, 120) : null
    const correctedDisease = body.correctedDisease
      ? String(body.correctedDisease).slice(0, 120).trim()
      : null
    const note = body.note ? String(body.note).slice(0, 500).trim() : ""

    const submitter = admin
      ? `admin ${admin.email} (${admin.id})`
      : `${doctorLabel(doctor!.name)} (${doctor!.id})`

    await db.correction.create({
      data: {
        symptomsText,
        symptoms: JSON.stringify([...new Set(symptoms)].sort()),
        predictedDisease,
        predictedSpeciality,
        correctedSpeciality,
        correctedDisease,
        correctedSeverity,
        note,
        source: admin ? "doctor" : "doctor", // filed by a clinician either way
        status: admin ? "approved" : "pending",
        submittedBy: submitter,
        reviewedBy: admin ? submitter : "",
        reviewedAt: admin ? new Date() : null,
      },
    })

    if (admin) invalidateCorrectionCache()

    return NextResponse.json({
      success: true,
      message: admin
        ? "Correction recorded and active in the override layer."
        : "Correction filed — an admin will review it before it takes effect.",
    })
  } catch (e) {
    console.error("[corrections POST] error:", e)
    return NextResponse.json(
      { success: false, message: "Could not file the correction." },
      { status: 500 }
    )
  }
}
