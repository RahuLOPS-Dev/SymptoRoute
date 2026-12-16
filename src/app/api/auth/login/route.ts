import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { verifyPassword } from "@/lib/auth"
import { issueOtp, createSession, isValidEmail } from "@/lib/otp-service"
import { rateLimit } from "@/lib/otp"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/login  { email, password } — step 1 of password sign-in.
 *
 * v54: NO patient session is issued here. Verifying the password only
 * unlocks an email code; the session comes from /api/auth/login/verify
 * after the code is confirmed. There is no direct entry without
 * verification.
 *
 * Exception — role "admin": the admin account is the operational trust
 * root (it cannot receive mail, so an email code there
 * would permanently lock the panel). Admins keep the classic direct
 * password session, same as the admin panel has always used. Everyone
 * else — patients — always gets the second factor.
 *
 * A light password-attempt limiter complements the OTP rate limits.
 *
 * v80: an unknown email burns the same scrypt cost as a known one, so
 * response timing cannot reveal which addresses are registered.
 */
const DUMMY_HASH =
  "9f1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f:9f1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f1e1c9c9f"

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const password = String(body?.password ?? "")

    if (!email || !password)
      return NextResponse.json({ success: false, message: "Email and password are required." }, { status: 400 })
    if (!isValidEmail(email))
      return NextResponse.json({ success: false, message: "Please enter a valid email address." }, { status: 400 })

    const attempts = rateLimit(`pw:try:${email}`, { windowMs: 15 * 60 * 1000, max: 10 })
    if (!attempts.ok) {
      return NextResponse.json(
        { success: false, message: "Too many attempts. Please wait a few minutes and try again." },
        { status: 429 }
      )
    }

    const user = await db.user.findUnique({ where: { email } })
    if (!user) {
      // v80: flatten the timing oracle — same scrypt cost whether or not
      // the account exists.
      verifyPassword(password, DUMMY_HASH)
      return NextResponse.json({ success: false, message: "Invalid email or password." }, { status: 401 })
    }
    if (!verifyPassword(password, user.password))
      return NextResponse.json({ success: false, message: "Invalid email or password." }, { status: 401 })

    // ── admin: direct session (see header comment) ──
    if (user.role === "admin") {
      const token = await createSession(user.id)
      const profile: UserProfile = {
        id: user.id, name: user.name, email: user.email,
        phone: user.phone, dob: user.dob, gender: user.gender,
        address1: user.address1, address2: user.address2,
        age: user.age, image: user.image, role: user.role,
      }
      return NextResponse.json({ success: true, message: "Welcome back!", token, user: profile })
    }

    // ── patient: password accepted → email code required ──
    const issued = await issueOtp({
      req,
      email,
      purpose: "pw-login",
      successMessage: `Password accepted — we emailed a verification code to ${email}.`,
    })
    if (!issued.ok)
      return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })

    return NextResponse.json({
      success: true,
      requiresOtp: true,
      message: issued.message,
    })
  } catch (e) {
    console.error("[auth/login]", e)
    return NextResponse.json({ success: false, message: "Login failed." }, { status: 500 })
  }
}
