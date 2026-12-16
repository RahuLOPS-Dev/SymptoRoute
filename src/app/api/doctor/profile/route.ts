import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getDoctorFromRequest } from "@/lib/auth"

/**
 * POST /api/doctor/profile  — update the logged-in doctor's profile.
 *
 * Doctors can edit:
 *   about, fees, address1, address2, workingHours (start/end/days),
 *   paused (the orange "Emergency pause" toggle).
 *
 * They CANNOT edit (admin-only):
 *   name, speciality, approved, available, password, email.
 *
 * Auth: requires a valid `doc.<id>.<sig>` token (401 otherwise).
 */
export async function POST(req: Request) {
  try {
    const doctor = await getDoctorFromRequest(req)
    if (!doctor)
      return NextResponse.json(
        { success: false, message: "Invalid or expired doctor session." },
        { status: 401 }
      )

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object")
      return NextResponse.json(
        { success: false, message: "Invalid request body." },
        { status: 400 }
      )

    const data: Record<string, unknown> = {}

    if (typeof body.about === "string") data.about = body.about.trim()
    if (typeof body.fees === "number" && !isNaN(body.fees) && body.fees >= 0)
      data.fees = body.fees
    if (typeof body.address1 === "string") data.address1 = body.address1.trim()
    if (typeof body.address2 === "string") data.address2 = body.address2.trim()

    // workingHours: accept either a pre-formatted string OR { start, end, days }.
    if (typeof body.workingHours === "string" && body.workingHours.trim()) {
      data.workingHours = body.workingHours.trim()
    } else if (body.workingHours && typeof body.workingHours === "object") {
      const wh = body.workingHours as { start?: string; end?: string; days?: number[] }
      if (typeof wh.start === "string" && typeof wh.end === "string") {
        const days = Array.isArray(wh.days)
          ? wh.days.filter((n) => typeof n === "number" && n >= 0 && n <= 6)
          : [1, 2, 3, 4, 5, 6]
        data.workingHours = `${wh.start}-${wh.end};${days.length ? days.join(",") : "1,2,3,4,5,6"}`
      }
    }

    if (typeof body.paused === "boolean") data.paused = body.paused

    if (Object.keys(data).length === 0)
      return NextResponse.json(
        { success: false, message: "No editable fields supplied." },
        { status: 400 }
      )

    await db.doctor.update({ where: { id: doctor.id }, data })
    return NextResponse.json({
      success: true,
      message: data.paused !== undefined
        ? data.paused
          ? "You are now paused — patients cannot book new slots."
          : "Pause lifted — you are accepting bookings again."
        : "Profile updated.",
    })
  } catch (e) {
    console.error("[route] src/app/api/doctor/profile/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not update profile." }, { status: 500 })
  }
}
