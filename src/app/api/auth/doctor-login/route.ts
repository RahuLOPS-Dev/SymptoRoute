import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { verifyPassword, signDoctorToken, toPublicDoctor } from "@/lib/auth"
import { slidingWindowAllowed, clientIp } from "@/lib/rate-limit"

/**
 * POST /api/auth/doctor-login  — doctor panel login.
 *
 * v80 security fix: the seeded plaintext fallback is GONE. Every Doctor row
 * must carry a scrypt "salt:hash" (the seed migrates old plaintext rows on
 * boot; the admin panel always stores hashed passwords). A stored value
 * without the salt:hash shape is refused outright.
 *
 * Rate limits (v80): 10 attempts / 15 min per IP and per email — online
 * password guessing is bounded even before the scrypt check runs.
 */
export async function POST(req: Request) {
  try {
    // per-IP budget (shared with nobody else)
    if (!slidingWindowAllowed(`doclogin:ip:${clientIp(req)}`, 10, 15 * 60 * 1000))
      return NextResponse.json(
        { success: false, message: "Too many attempts from this device. Please try again later." },
        { status: 429 }
      )

    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const password = String(body?.password ?? "")

    if (!email || !password)
      return NextResponse.json(
        { success: false, message: "Email and password are required." },
        { status: 400 }
      )

    // per-email budget (checked after parsing so a bad body never burns it)
    if (!slidingWindowAllowed(`doclogin:email:${email}`, 10, 15 * 60 * 1000))
      return NextResponse.json(
        { success: false, message: "Too many attempts for this account. Please try again later." },
        { status: 429 }
      )

    const doctor = await db.doctor.findUnique({ where: { email } })
    if (!doctor || !doctor.password.includes(":") || !verifyPassword(password, doctor.password))
      return NextResponse.json(
        { success: false, message: "Invalid email or password." },
        { status: 401 }
      )

    const token = signDoctorToken(doctor.id, doctor.tokenVersion ?? 0)

    return NextResponse.json({
      success: true,
      message: `Welcome back, ${doctor.name}!`,
      token,
      doctor: toPublicDoctor(doctor),
    })
  } catch (e) {
    console.error("[doctor-login]", e)
    return NextResponse.json({ success: false, message: "Doctor login failed." }, { status: 500 })
  }
}
