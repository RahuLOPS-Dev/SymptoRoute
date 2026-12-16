import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { toPublicDoctor } from "@/lib/auth"

// GET /api/doctors  — public list of all APPROVED doctors only.
// Un-approved doctors are admin-pending and must not appear to patients.
export async function GET() {
  try {
    const doctors = await db.doctor.findMany({
      where: { approved: true },
      orderBy: { createdAt: "asc" },
    })
    return NextResponse.json({
      success: true,
      doctors: doctors.map((d) => toPublicDoctor(d)),
    })
  } catch (e) {
    console.error("[route] src/app/api/doctors/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not load doctors.", doctors: [] }, { status: 500 })
  }
}
