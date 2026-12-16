import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { toPublicDoctor } from "@/lib/auth"

// GET /api/doctors/[id]  — single doctor detail (public, approved only)
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const doctor = await db.doctor.findUnique({ where: { id } })
    if (!doctor || !doctor.approved)
      return NextResponse.json({ success: false, message: "Doctor not found." }, { status: 404 })
    return NextResponse.json({ success: true, doctor: toPublicDoctor(doctor) })
  } catch (e) {
    console.error("[route] src/app/api/doctors/[id]/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not load doctor." }, { status: 500 })
  }
}
