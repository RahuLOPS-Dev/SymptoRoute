import { NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { db } from "@/lib/db"
import { consumeOtp, createSession } from "@/lib/otp-service"
import { hashPassword } from "@/lib/auth"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/google/verify  { email, code } — step 2 of Google sign-in.
 *
 * Confirms the code that was emailed to the Google address (purpose
 * "google") and only then issues the session. First success creates the
 * account — with an unguessable random password hash (no usable password;
 * the address keeps signing in via codes) and, when the sign-in came
 * through the REAL Google button, the verified Google name + photo that
 * rode along in the pending OTP row. Admin-role addresses are refused,
 * same as the classic email-code login.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const code = String(body?.code ?? "").trim()

    const result = await consumeOtp(email, code, "google", req)
    if (!result.ok)
      return NextResponse.json({ success: false, message: result.message }, { status: result.status })

    // Verified Google profile captured when the ID token was checked —
    // used ONLY to create a new account. An existing profile is never
    // overwritten (the user may have customised theirs since).
    let googleName = ""
    let googlePicture: string | null = null
    if (result.meta) {
      try {
        const m = JSON.parse(result.meta) as { name?: unknown; picture?: unknown }
        googleName = typeof m.name === "string" ? m.name.trim().slice(0, 80) : ""
        const pic = typeof m.picture === "string" ? m.picture.trim() : ""
        // Same rule as POST /api/auth/profile: https URLs only, ≤600 chars.
        googlePicture = /^https:\/\//.test(pic) && pic.length <= 600 ? pic : null
      } catch {
        // meta is best-effort; fall back to the email-derived name below.
      }
    }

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
      user = await db.user.create({
        data: {
          email,
          name: googleName || fallbackName || "Patient",
          // Real Google avatar (https, ≤600 chars) when the sign-in came
          // through the Google button; otherwise the profile photo starts
          // empty as before.
          image: googlePicture ?? undefined,
          // No usable password for Google-code accounts: the scrypt hash of
          // a random secret nobody knows. Sign-in for this address is
          // code-only (Google flow / email-code tab).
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
    console.error("[route] src/app/api/auth/google/verify/route.ts", e)
    return NextResponse.json({ success: false, message: "Verification failed." }, { status: 500 })
  }
}
