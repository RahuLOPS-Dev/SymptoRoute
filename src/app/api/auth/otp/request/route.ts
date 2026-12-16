import { NextResponse } from "next/server"
import { issueOtp } from "@/lib/otp-service"

/**
 * POST /api/auth/otp/request  { email, name? }
 *
 * Classic passwordless login (email-code tab). Generates a 6-digit code and
 * DELIVERS IT BY EMAIL ONLY — it is never included in any API response
 * (see src/lib/mailer.ts for the delivery chain). The code row is persisted
 * only after a successful delivery, so no "phantom" codes exist for emails
 * that were never sent. Responses are generic and never reveal whether an
 * address has an account.
 *
 * v54: the issue machinery (rate limits, hashing, single-active-code) moved
 * to src/lib/otp-service.ts, shared by every OTP-verified auth path.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()
    const name = String(body?.name ?? "").trim()

    const issued = await issueOtp({
      req,
      email,
      purpose: "login",
      name, // used only if this address has no account at verify time
      successMessage: `We sent a 6-digit login code to ${email}. If it doesn't arrive within a minute, check your spam folder.`,
    })
    if (!issued.ok)
      return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })

    return NextResponse.json({ success: true, message: issued.message })
  } catch (e) {
    console.error("[route] src/app/api/auth/otp/request/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not send the code." }, { status: 500 })
  }
}
