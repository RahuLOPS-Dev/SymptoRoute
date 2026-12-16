import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getDoctorFromRequest } from "@/lib/auth"
import { readSlots, writeSlots } from "@/lib/slots"

/**
 * PATCH /api/doctor/appointments/[id]  — mark complete or cancel.
 *
 * Ownership-checked: the appointment's `doctorId` MUST match the
 * logged-in doctor's id. Otherwise 403.
 *
 * Body: { action: "complete" | "cancel" }
 *
 * Cancelling frees the slot back up on the doctor's calendar.
 *
 * Auth: requires a valid `doc.<id>.<sig>` token (401 otherwise).
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const doctor = await getDoctorFromRequest(req)
    if (!doctor)
      return NextResponse.json(
        { success: false, message: "Invalid or expired doctor session." },
        { status: 401 }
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

    // ── ownership check ──
    if (appt.doctorId !== doctor.id)
      return NextResponse.json(
        { success: false, message: "This appointment belongs to another doctor." },
        { status: 403 }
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
    // ── QA fix (TC-AP-08b): a completed visit can no longer be cancelled ──
    if (appt.isCompleted)
      return NextResponse.json(
        { success: false, message: "This appointment is already completed — it cannot be cancelled." },
        { status: 400 }
      )
    await db.appointment.update({ where: { id }, data: { cancelled: true } })

    // free the slot back up
    const slots = readSlots(doctor.slotsBooked)
    const daySlots = slots[appt.slotDate] || []
    slots[appt.slotDate] = daySlots.filter((t) => t !== appt.slotTime)
    if (slots[appt.slotDate].length === 0) delete slots[appt.slotDate]
    await db.doctor.update({
      where: { id: doctor.id },
      data: { slotsBooked: writeSlots(slots) },
    })

    return NextResponse.json({ success: true, message: "Appointment cancelled." })
  } catch (e) {
    console.error("[route] src/app/api/doctor/appointments/[id]/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not update appointment." }, { status: 500 })
  }
}
