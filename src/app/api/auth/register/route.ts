import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { hashPassword } from "@/lib/auth"
import { issueOtp, isValidEmail } from "@/lib/otp-service"

/**
 * POST /api/auth/register  { name, age, gender, email, password } — step 1
 * of signup (the multi-step form: about-you → credentials → code).
 *
 * v54: the account is NOT created here. This validates the details, hashes
 * the password, and emails a verification code (purpose "pw-register").
 * The scrypt password hash plus the about-you answers (age, gender) ride
 * along in the OtpCode row's `meta` payload (never the plaintext password)
 * and are used by /api/auth/register/verify to create the account once the
 * code is confirmed. No verified email, no account — no direct entry
 * without verification.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const name = String(body?.name ?? "").trim()
    const email = String(body?.email ?? "").trim().toLowerCase()
    const password = String(body?.password ?? "")
    const age = String(body?.age ?? "").trim()
    const gender = String(body?.gender ?? "Not Selected").trim()

    if (!name || !email || !password)
      return NextResponse.json({ success: false, message: "Name, email and password are required." }, { status: 400 })
    if (password.length < 8)
      return NextResponse.json({ success: false, message: "Password must be at least 8 characters." }, { status: 400 })
    if (!isValidEmail(email))
      return NextResponse.json({ success: false, message: "Please enter a valid email address." }, { status: 400 })

    // About-you answers (both optional in the UI, but validated when present).
    if (age !== "" && age !== "Not Selected") {
      const n = Number(age)
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return NextResponse.json({ success: false, message: "Please enter a valid age between 1 and 120." }, { status: 400 })
    }
    const GENDERS = new Set(["Not Selected", "Male", "Female", "Other"])
    if (!GENDERS.has(gender))
      return NextResponse.json({ success: false, message: "Please choose a valid gender." }, { status: 400 })

    const existing = await db.user.findUnique({ where: { email } })
    if (existing)
      return NextResponse.json({ success: false, message: "An account with that email already exists." }, { status: 409 })

    const issued = await issueOtp({
      req,
      email,
      purpose: "pw-register",
      name,
      // Pending signup payload — consumed by register/verify, scrubbed on use.
      meta: {
        name,
        passwordHash: hashPassword(password),
        age: age === "" ? "Not Selected" : age,
        gender,
      },
      successMessage: `We emailed a verification code to ${email}. Enter it to create your account.`,
    })
    if (!issued.ok)
      return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })

    return NextResponse.json({
      success: true,
      requiresOtp: true,
      message: issued.message,
    })
  } catch (e) {
    console.error("[route] src/app/api/auth/register/route.ts", e)
    return NextResponse.json({ success: false, message: "Registration failed." }, { status: 500 })
  }
}
