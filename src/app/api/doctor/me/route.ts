import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getDoctorFromRequest, toPublicDoctor } from "@/lib/auth"
import { doctorStatus } from "@/lib/availability"

/**
 * GET /api/doctor/me  — current logged-in doctor profile.
 *
 * Auth: requires a valid `doc.<id>.<sig>` token (401 otherwise).
 */
export async function GET(req: Request) {
  try {
    const doctor = await getDoctorFromRequest(req)
    if (!doctor)
      return NextResponse.json(
        { success: false, message: "Invalid or expired doctor session." },
        { status: 401 }
      )

    const status = doctorStatus(
      doctor.workingHours,
      doctor.available,
      doctor.paused,
      doctor.approved
    )

    return NextResponse.json({
      success: true,
      doctor: toPublicDoctor(doctor),
      statusLabel: status.label,
      statusTone: status.tone,
    })
  } catch (e) {
    console.error("[route] src/app/api/doctor/me/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not load doctor profile." }, { status: 500 })
  }
}
