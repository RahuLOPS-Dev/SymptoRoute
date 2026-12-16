import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { consumeOtp, createSession } from "@/lib/otp-service"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/login/verify  { email, code } — step 2 of password sign-in.
 *
 * Confirms the email code that /api/auth/login issued (purpose "pw-login")
 * and ONLY THEN creates the 30-day session. A wrong/expired/reused code
 * never yields a token — there is no direct entry without verification.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const code = String(body?.code ?? "").trim()

    const result = await consumeOtp(email, code, "pw-login", req)
    if (!result.ok)
      return NextResponse.json({ success: false, message: result.message }, { status: result.status })

    const user = await db.user.findUnique({ where: { email } })
    if (!user) {
      // The account vanished between step 1 and step 2 — treat as failure.
      return NextResponse.json(
        { success: false, message: "Account not found. Please start again." },
        { status: 404 }
      )
    }

    const token = await createSession(user.id)

    const profile: UserProfile = {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      dob: user.dob,
      gender: user.gender,
      address1: user.address1,
      address2: user.address2,
      age: user.age,
      image: user.image,
      role: user.role,
    }

    return NextResponse.json({
      success: true,
      message: "Welcome back!",
      token,
      user: profile,
    })
  } catch (e) {
    console.error("[route] src/app/api/auth/login/verify/route.ts", e)
    return NextResponse.json({ success: false, message: "Verification failed." }, { status: 500 })
  }
}
