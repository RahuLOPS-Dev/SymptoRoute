import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { issueOtp, isValidEmail } from "@/lib/otp-service"

/**
 * POST /api/auth/password/forgot  { email } — step 1 of password reset.
 *
 * Sends a reset code (purpose "pw-reset") to the account's address. The
 * code is later verified TOGETHER with the new password in one atomic
 * request (see /api/auth/password/reset) — no intermediate "reset ticket"
 * window exists.
 *
 * v80: enumeration-safe. The response is IDENTICAL whether or not the
 * address has an account (and whether it is an admin) — "No account found"
 * was a registration-status oracle on a medical site.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()

    if (!email || !isValidEmail(email))
      return NextResponse.json(
        { success: false, message: "Please enter a valid email address." },
        { status: 400 }
      )

    const user = await db.user.findUnique({ where: { email } })

    // Admin addresses get the same generic message as everyone else (they
    // never receive a code; the admin password is managed on the server).
    if (user && user.role !== "admin") {
      const issued = await issueOtp({
        req,
        email,
        purpose: "pw-reset",
        successMessage: "If an account exists for that address, a reset code is on its way.",
      })
      if (!issued.ok)
        // delivery failures (503) are honest infrastructure states — keep
        // them so an honest user can distinguish "mail is down" from "sent"
        return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })
    }

    return NextResponse.json({
      success: true,
      message: "If an account exists for that address, a reset code is on its way.",
    })
  } catch (e) {
    console.error("[password/forgot]", e)
    return NextResponse.json({ success: false, message: "Could not send the reset code." }, { status: 500 })
  }
}
