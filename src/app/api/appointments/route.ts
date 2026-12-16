import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import type { Appointment } from "@/lib/types"

// GET /api/appointments  — list current user's appointments (newest first)
//
// v80 security fix: the POST handler (book-without-payment) is REMOVED.
// The product flow is create-order → Razorpay checkout → /api/payment/verify
// (the only booking path since v61). The old POST endpoint let any logged-in
// patient book any doctor/slot for free by calling the API directly, and
// nothing downstream gated on paymentStatus. Booking must go through the
// payment-verified route.

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    const rows = await db.appointment.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    })

    const appointments: Appointment[] = rows.map((r) => ({
      id: r.id, userId: r.userId, doctorId: r.doctorId,
      slotDate: r.slotDate, slotTime: r.slotTime, amount: r.amount,
      cancelled: r.cancelled, isCompleted: r.isCompleted,
      userName: r.userName, userEmail: r.userEmail,
      doctorName: r.doctorName, doctorSpeciality: r.doctorSpeciality,
      doctorImage: r.doctorImage, doctorDegree: r.doctorDegree,
      doctorFees: r.doctorFees, doctorAddress1: r.doctorAddress1,
      doctorAddress2: r.doctorAddress2, createdAt: r.createdAt.toISOString(),
    }))

    return NextResponse.json({ success: true, appointments })
  } catch (e) {
    console.error("[appointments GET]", e)
    return NextResponse.json({ success: false, message: "Could not load appointments.", appointments: [] }, { status: 500 })
  }
}
