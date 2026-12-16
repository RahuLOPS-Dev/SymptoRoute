import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/auth"

/**
 * GET /api/admin/users  — every registered patient/admin user.
 *
 * The `password` field is NEVER included in the response (not even the
 * hash). We return role + createdAt so the admin can spot admin accounts
 * and recently-joined patients.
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

    const rows = await db.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        gender: true,
        age: true,
        dob: true,
        address1: true,
        address2: true,
        image: true,
        role: true,
        createdAt: true,
      },
    })

    const users = rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      gender: u.gender,
      age: u.age,
      dob: u.dob,
      address1: u.address1,
      address2: u.address2,
      image: u.image,
      role: u.role,
      createdAt: u.createdAt.toISOString(),
    }))

    return NextResponse.json({ success: true, users })
  } catch (e) {
    console.error("[route] src/app/api/admin/users/route.ts", e)
    return NextResponse.json(
      { success: false, message: "Could not load users.", users: [] },
      { status: 500 }
    )
  }
}
