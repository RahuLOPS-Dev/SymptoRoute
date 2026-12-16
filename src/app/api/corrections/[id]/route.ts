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
 * PATCH /api/corrections/[id] — review a queued correction.
 *
 * Auth & separation of powers:
 *   • admins  may approve/reject ANY correction (admins are the trust root)
 *   • doctors may approve/reject PATIENT-submitted feedback only
 *     (a doctor can never approve a correction filed by another clinician —
 *     that always requires an admin; this blocks a compromised doctor
 *     account from laundering its own submissions through review)
 *
 * Body:
 *   { action: "approve" | "reject", correctedSpeciality?, correctedDisease?,
 *     correctedSeverity?, note? }
 *
 * Reviewers may refine the correction while approving (e.g. a patient said
 * "Dermatologists" but the doctor knows it is Gynecology — approve with the
 * right speciality). The approved row becomes active in the override layer
 * IMMEDIATELY (cache invalidated) — "never make the same mistake again"
 * starts the second the approve button is pressed.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const body = await req.json().catch(() => null)
    const action = body?.action
    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { success: false, message: "action must be \"approve\" or \"reject\"." },
        { status: 400 }
      )
    }

    const admin = await requireAdmin(req)
    const doctor = admin ? null : await getDoctorFromRequest(req)
    if (!admin && !doctor) {
      return NextResponse.json({ success: false, message: "Doctor or admin session required." }, { status: 401 })
    }

    const row = await db.correction.findUnique({ where: { id } })
    if (!row) {
      return NextResponse.json({ success: false, message: "Correction not found." }, { status: 404 })
    }
    if (row.status !== "pending") {
      return NextResponse.json(
        { success: false, message: `This correction was already ${row.status}.` },
        { status: 409 }
      )
    }

    // Separation of powers: doctors may only review patient feedback.
    if (!admin && row.source !== "patient") {
      return NextResponse.json(
        { success: false, message: "Corrections filed by clinicians can only be reviewed by an admin." },
        { status: 403 }
      )
    }

    const reviewer = admin ? `admin ${admin.email}` : doctorLabel(doctor!.name)

    if (action === "reject") {
      const updated = await db.correction.update({
        where: { id },
        data: { status: "rejected", reviewedBy: reviewer, reviewedAt: new Date() },
      })
      return NextResponse.json({ success: true, correction: toCorrectionDTO(updated) })
    }

    // Approve — validate/refine the verified answer.
    let correctedSpeciality = row.correctedSpeciality
    if (body.correctedSpeciality != null) {
      correctedSpeciality = String(body.correctedSpeciality).trim()
      if (!isCorrectableSpeciality(correctedSpeciality)) {
        return NextResponse.json({ success: false, message: "Invalid corrected speciality." }, { status: 400 })
      }
    }
    if (!isCorrectableSpeciality(correctedSpeciality)) {
      return NextResponse.json(
        { success: false, message: "Cannot approve without a valid corrected speciality." },
        { status: 400 }
      )
    }

    const correctedDisease =
      body.correctedDisease != null
        ? String(body.correctedDisease).slice(0, 120).trim() || null
        : row.correctedDisease
    let correctedSeverity = body.correctedSeverity != null ? String(body.correctedSeverity) : row.correctedSeverity
    if (!isSeverity(correctedSeverity)) correctedSeverity = "moderate"
    const note = body.note != null ? String(body.note).slice(0, 500).trim() : row.note

    const updated = await db.correction.update({
      where: { id },
      data: {
        status: "approved",
        correctedSpeciality,
        correctedDisease,
        correctedSeverity,
        note,
        reviewedBy: reviewer,
        reviewedAt: new Date(),
      },
    })

    // Effective immediately — the override layer must not serve the old
    // state for up to 30s after an approval.
    invalidateCorrectionCache()

    return NextResponse.json({ success: true, correction: toCorrectionDTO(updated) })
  } catch (e) {
    console.error("[corrections PATCH] error:", e)
    return NextResponse.json(
      { success: false, message: "Could not update the correction." },
      { status: 500 }
    )
  }
}
