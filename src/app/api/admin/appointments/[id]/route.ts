import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/auth"
import { readSlots, writeSlots } from "@/lib/slots"

/**
 * PATCH /api/admin/appointments/[id]  — mark completed or cancelled.
 *
 * Body: { action: "complete" | "cancel" }
 *
 * Cancelling also frees the slot back up on the doctor's calendar
 * (mirrors the patient-side cancel route).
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
    const action = String(body?.action ?? "").toLowerCase()

    if (action !== "complete" && action !== "cancel")
      return NextResponse.json(
        { success: false, message: "Action must be 'complete' or 'cancel'." },
        { status: 400 }
      )

    const appt = await db.appointment.findUnique({ where: { id } })
    if (!appt)
      return NextResponse.json(
        { success: false, message: "Appointment not found." },
        { status: 404 }
      )

    if (action === "complete") {
      if (appt.isCompleted)
        return NextResponse.json(
          { success: false, message: "Already marked completed." },
          { status: 400 }
        )
      // v80 state-machine fix: completing a CANCELLED appointment used to
      // resurrect it (cancelled:false + isCompleted:true) while its freed
      // slot may already be rebooked — double-booked records and inflated
      // revenue stats. A cancelled visit is history.
      if (appt.cancelled)
        return NextResponse.json(
          { success: false, message: "This appointment was cancelled — it cannot be completed." },
          { status: 400 }
        )
      await db.appointment.update({
        where: { id },
        data: { isCompleted: true },
      })
      return NextResponse.json({ success: true, message: "Marked completed." })
    }

    // cancel
    if (appt.cancelled)
      return NextResponse.json(
        { success: false, message: "Already cancelled." },
        { status: 400 }
      )
    await db.appointment.update({ where: { id }, data: { cancelled: true } })

    // free the slot back up
    const doctor = await db.doctor.findUnique({ where: { id: appt.doctorId } })
    if (doctor) {
      const slots = readSlots(doctor.slotsBooked)
      const daySlots = slots[appt.slotDate] || []
      slots[appt.slotDate] = daySlots.filter((t) => t !== appt.slotTime)
      if (slots[appt.slotDate].length === 0) delete slots[appt.slotDate]
      await db.doctor.update({
        where: { id: doctor.id },
        data: { slotsBooked: writeSlots(slots) },
      })
    }

    return NextResponse.json({ success: true, message: "Appointment cancelled." })
  } catch (e) {
    console.error("[route] src/app/api/admin/appointments/[id]/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not update appointment." }, { status: 500 })
  }
}
