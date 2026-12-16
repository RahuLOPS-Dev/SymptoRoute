import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { consumeOtp, createSession } from "@/lib/otp-service"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/register/verify  { email, code } — step 2 of signup.
 *
 * Confirms the emailed code (purpose "pw-register") and creates the account
 * from the payload captured at step 1. If an account appeared for the
 * address in the meantime (e.g. via the email-code or Google flow), the
 * verified code still proves address ownership, so the chosen password is
 * attached to that account instead of creating a duplicate.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const code = String(body?.code ?? "").trim()

    const result = await consumeOtp(email, code, "pw-register", req)
    if (!result.ok)
      return NextResponse.json({ success: false, message: result.message }, { status: result.status })

    // Payload from step 1 (name + about-you answers + scrypt password hash).
    let meta: { name?: string; passwordHash?: string; age?: string; gender?: string } = {}
    try {
      meta = result.meta ? JSON.parse(result.meta) : {}
    } catch {
      meta = {}
    }
    const name = String(meta.name ?? "").trim()
    const passwordHash = String(meta.passwordHash ?? "")
    if (!name || !passwordHash.includes(":")) {
      return NextResponse.json(
        { success: false, message: "Your registration expired. Please sign up again." },
        { status: 400 }
      )
    }
    const age = String(meta.age ?? "Not Selected")
    const gender = String(meta.gender ?? "Not Selected")

    let created = false
    let user = await db.user.findUnique({ where: { email } })
    if (user) {
      // Address already has an account (created via another verified flow) —
      // attach the freshly chosen password to it.
      user = await db.user.update({ where: { id: user.id }, data: { password: passwordHash } })
    } else {
      user = await db.user.create({
        data: { name, email, password: passwordHash, age, gender },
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
    console.error("[route] src/app/api/auth/register/verify/route.ts", e)
    return NextResponse.json({ success: false, message: "Verification failed." }, { status: 500 })
  }
}
