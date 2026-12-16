import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin, hashPassword } from "@/lib/auth"

/**
 * PATCH /api/admin/doctors/[id]  — edit any doctor field.
 *
 * Body fields (all optional): name, speciality, degree, experience, fees,
 * about, address1, address2, workingHours, password, available, paused,
 * approved.
 *
 * `password` (if non-empty) is hashed before storing. Empty/null password
 * is ignored — use the admin UI "reset password" pattern explicitly.
 *
 * Auth: admin only (403 otherwise).
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const { id } = await params
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object")
      return NextResponse.json(
        { success: false, message: "Invalid request body." },
        { status: 400 }
      )

    const existing = await db.doctor.findUnique({ where: { id } })
    if (!existing)
      return NextResponse.json(
        { success: false, message: "Doctor not found." },
        { status: 404 }
      )

    const data: Record<string, unknown> = {}
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim()
    if (typeof body.speciality === "string" && body.speciality.trim()) data.speciality = body.speciality.trim()
    if (typeof body.degree === "string") data.degree = body.degree.trim()
    if (typeof body.experience === "number" && !isNaN(body.experience)) data.experience = body.experience
    if (typeof body.fees === "number" && !isNaN(body.fees)) data.fees = body.fees
    if (typeof body.about === "string") data.about = body.about.trim()
    if (typeof body.address1 === "string") data.address1 = body.address1.trim()
    if (typeof body.address2 === "string") data.address2 = body.address2.trim()
    if (typeof body.workingHours === "string" && body.workingHours.trim()) data.workingHours = body.workingHours.trim()
    if (typeof body.image === "string" && body.image.trim()) data.image = body.image.trim()
    if (typeof body.available === "boolean") data.available = body.available
    if (typeof body.paused === "boolean") data.paused = body.paused
    if (typeof body.approved === "boolean") data.approved = body.approved
    if (typeof body.password === "string" && body.password.trim()) {
      if (body.password.trim().length < 8)
        return NextResponse.json(
          { success: false, message: "Password needs at least 8 characters." },
          { status: 400 }
        )
      data.password = hashPassword(body.password.trim())
      // v80: a password change revokes every previously issued doctor
      // token (see getDoctorFromRequest / signDoctorToken).
      data.tokenVersion = (existing.tokenVersion ?? 0) + 1
    }

    if (Object.keys(data).length === 0)
      return NextResponse.json(
        { success: false, message: "No fields to update." },
        { status: 400 }
      )

    await db.doctor.update({ where: { id }, data })
    return NextResponse.json({ success: true, message: "Doctor updated." })
  } catch (e) {
    console.error("[admin/doctors/[id] PATCH]", e)
    return NextResponse.json({ success: false, message: "Could not update doctor." }, { status: 500 })
  }
}

/**
 * DELETE /api/admin/doctors/[id]  — remove a doctor and all their
 * appointments. Cascading delete keeps the appointments table clean.
 *
 * Auth: admin only (403 otherwise).
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const { id } = await params
    const existing = await db.doctor.findUnique({ where: { id } })
    if (!existing)
      return NextResponse.json(
        { success: false, message: "Doctor not found." },
        { status: 404 }
      )

    // delete appointments first (no cascade relation configured on Doctor)
    await db.appointment.deleteMany({ where: { doctorId: id } })
    await db.doctor.delete({ where: { id } })

    return NextResponse.json({
      success: true,
      message: `Removed ${existing.name} and their appointments.`,
    })
  } catch (e) {
    console.error("[admin/doctors/[id] DELETE]", e)
    return NextResponse.json({ success: false, message: "Could not delete doctor." }, { status: 500 })
  }
}
