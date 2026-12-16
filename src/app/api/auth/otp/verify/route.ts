import { NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { db } from "@/lib/db"
import { consumeOtp, createSession } from "@/lib/otp-service"
import { hashPassword } from "@/lib/auth"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/otp/verify  { email, code }
 *
 * Classic passwordless login (email-code tab). Checks the code (hash +
 * expiry + attempt budget), consumes it on success, then issues a normal
 * 30-day Session token — the exact same session mechanism every other
 * verified flow uses, so appointments/profile/chat keep working unchanged.
 * If the address has no account yet, one is created NOW (with the name
 * captured at request time); OTP accounts get an unguessable random
 * password hash, i.e. no usable password at all.
 *
 * Messages are deliberately GENERIC (no attempt counts, no exact waits) —
 * users and attackers don't get a map of the defenses.
 *
 * Guard: role="admin" accounts cannot log in via OTP (the admin panel is
 * password-only by design). v54: only purpose "login" codes verify here —
 * codes issued for password sign-in, signup, reset or Google can never be
 * replayed through this endpoint (and vice versa).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const code = String(body?.code ?? "").trim()

    const result = await consumeOtp(email, code, "login", req)
    if (!result.ok)
      return NextResponse.json({ success: false, message: result.message }, { status: result.status })

    // Find-or-create the account.
    let user = await db.user.findUnique({ where: { email } })
    if (user?.role === "admin") {
      return NextResponse.json(
        { success: false, message: "Admin accounts must use the admin password login." },
        { status: 403 }
      )
    }

    let created = false
    if (!user) {
      const fallbackName = email
        .split("@")[0]
        .replace(/[._-]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim()
      // The optional name captured at request time rides on the consumed row.
      const requestedName = result.name.trim()
      user = await db.user.create({
        data: {
          email,
          name: requestedName || fallbackName || "Patient",
          // No usable password for OTP accounts: store the scrypt hash of a
          // random 48-hex-char secret nobody knows. Login is code-only.
          password: hashPassword(randomBytes(24).toString("hex")),
        },
      })
      created = true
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
      message: created ? "Account created — welcome to SymptoRoute!" : "Welcome back!",
      token,
      user: profile,
      created,
    })
  } catch (e) {
    console.error("[route] src/app/api/auth/otp/verify/route.ts", e)
    return NextResponse.json({ success: false, message: "Verification failed." }, { status: 500 })
  }
}
