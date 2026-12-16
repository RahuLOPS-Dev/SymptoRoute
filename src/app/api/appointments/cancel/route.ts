import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"

function readSlots(stored: string): Record<string, string[]> {
  try {
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}
function writeSlots(map: Record<string, string[]>): string {
  return JSON.stringify(map)
}

// POST /api/appointments/cancel  { appointmentId }
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    const body = await req.json().catch(() => null)
    const appointmentId = String(body?.appointmentId ?? "")
    if (!appointmentId)
      return NextResponse.json({ success: false, message: "Appointment id is required." }, { status: 400 })

    const appt = await db.appointment.findUnique({ where: { id: appointmentId } })
    if (!appt)
      return NextResponse.json({ success: false, message: "Appointment not found." }, { status: 404 })
    if (appt.userId !== user.id)
      return NextResponse.json({ success: false, message: "This appointment belongs to another account." }, { status: 403 })
    if (appt.cancelled)
      return NextResponse.json({ success: false, message: "This appointment is already cancelled." }, { status: 400 })
    // ── QA fix (TC-AP-08b): a completed visit is history — it can't be cancelled ──
    if (appt.isCompleted)
      return NextResponse.json({ success: false, message: "This appointment was already completed, so it can no longer be cancelled." }, { status: 400 })

    await db.appointment.update({ where: { id: appointmentId }, data: { cancelled: true } })

    // free the slot back up
    const doctor = await db.doctor.findUnique({ where: { id: appt.doctorId } })
    if (doctor) {
      const slots = readSlots(doctor.slotsBooked)
      const daySlots = slots[appt.slotDate] || []
      slots[appt.slotDate] = daySlots.filter((t) => t !== appt.slotTime)
      if (slots[appt.slotDate].length === 0) delete slots[appt.slotDate]
      await db.doctor.update({ where: { id: doctor.id }, data: { slotsBooked: writeSlots(slots) } })
    }

    return NextResponse.json({ success: true, message: "Appointment cancelled." })
  } catch (e) {
    console.error("[route] src/app/api/appointments/cancel/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not cancel the appointment." }, { status: 500 })
  }
}
