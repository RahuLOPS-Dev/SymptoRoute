import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/auth"

/**
 * GET /api/admin/appointments  — every appointment in the system.
 *
 * Auth: admin only (403 otherwise).
 */
export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const rows = await db.appointment.findMany({
      orderBy: { createdAt: "desc" },
    })

    const appointments = rows.map((r) => ({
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
    console.error("[route] src/app/api/admin/appointments/route.ts", e)
    return NextResponse.json(
      { success: false, message: "Could not load appointments.", appointments: [] },
      { status: 500 }
    )
  }
}
