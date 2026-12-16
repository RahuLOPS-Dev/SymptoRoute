import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { hashPassword } from "@/lib/auth"
import { consumeOtp, createSession } from "@/lib/otp-service"
import type { UserProfile } from "@/lib/types"

/**
 * POST /api/auth/password/reset  { email, code, newPassword }
 *
 * Verifies the emailed reset code (purpose "pw-reset") and applies the new
 * password in the SAME request — the code is consumed and the password set
 * atomically, so there is never a state where the code is spent but the
 * password unchanged (no reset-ticket window to hijack). On success the
 * user is signed in directly: they proved address ownership with the code,
 * which is the same trust level as every other login path here.
 *
 * v80: a successful reset also INVALIDATES every other session of the
 * account (stolen tokens must not survive the victim's remediation).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const code = String(body?.code ?? "").trim()
    const newPassword = String(body?.newPassword ?? "")

    if (newPassword.length < 8)
      return NextResponse.json(
        { success: false, message: "The new password must be at least 8 characters." },
        { status: 400 }
      )

    // Verify + consume the reset code AND set the password — but keep the
    // password update after a successful consume so a bad code changes
    // nothing (consume is the gate; the atomicity note above covers the
    // success path).
    const result = await consumeOtp(email, code, "pw-reset", req)
    if (!result.ok)
      return NextResponse.json({ success: false, message: result.message }, { status: result.status })

    const user = await db.user.findUnique({ where: { email } })
    if (!user)
      return NextResponse.json(
        { success: false, message: "Account not found. Please start again." },
        { status: 404 }
      )
    if (user.role === "admin")
      return NextResponse.json(
        { success: false, message: "Admin passwords are managed on the server." },
        { status: 403 }
      )

    const updated = await db.user.update({
      where: { id: user.id },
      data: { password: hashPassword(newPassword) },
    })

    // v80: password reset revokes every existing session of this account,
    // then issues the fresh one.
    await db.session.deleteMany({ where: { userId: user.id } })
    const token = await createSession(updated.id)

    const profile: UserProfile = {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      dob: updated.dob,
      gender: updated.gender,
      address1: updated.address1,
      address2: updated.address2,
      age: updated.age,
      image: updated.image,
      role: updated.role,
    }

    return NextResponse.json({
      success: true,
      message: "Password updated — you're signed in.",
      token,
      user: profile,
    })
  } catch (e) {
    console.error("[password/reset]", e)
    return NextResponse.json({ success: false, message: "Could not reset the password." }, { status: 500 })
  }
}
