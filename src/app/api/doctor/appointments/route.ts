import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getDoctorFromRequest } from "@/lib/auth"
import type { Appointment } from "@/lib/types"

/**
 * GET /api/doctor/appointments  — all appointments belonging to the
 * logged-in doctor, newest first.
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

    const rows = await db.appointment.findMany({
      where: { doctorId: doctor.id },
      orderBy: { createdAt: "desc" },
    })

    const appointments: Appointment[] = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      doctorId: r.doctorId,
      slotDate: r.slotDate,
      slotTime: r.slotTime,
      amount: r.amount,
      cancelled: r.cancelled,
      isCompleted: r.isCompleted,
      userName: r.userName,
      userEmail: r.userEmail,
      doctorName: r.doctorName,
      doctorSpeciality: r.doctorSpeciality,
      doctorImage: r.doctorImage,
      doctorDegree: r.doctorDegree,
      doctorFees: r.doctorFees,
      doctorAddress1: r.doctorAddress1,
      doctorAddress2: r.doctorAddress2,
      createdAt: r.createdAt.toISOString(),
    }))

    return NextResponse.json({ success: true, appointments })
  } catch (e) {
    console.error("[route] src/app/api/doctor/appointments/route.ts", e)
    return NextResponse.json(
      { success: false, message: "Could not load appointments.", appointments: [] },
      { status: 500 }
    )
  }
}
