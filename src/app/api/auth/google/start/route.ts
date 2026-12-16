import { NextResponse } from "next/server"
import { issueOtp, isValidEmail } from "@/lib/otp-service"

/**
 * POST /api/auth/google/start  { email } — step 1 of Google sign-in.
 *
 * "Continue with Google" collects the address of the user's Google account
 * and sends a verification code to it (purpose "google"). The code — not a
 * session — is what comes back from this step; signing in is only possible
 * after the address is verified via /api/auth/google/verify. Any valid
 * address works (gmail.com or Google Workspace), because Google accounts
 * are not limited to gmail.com.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const email = String(body?.email ?? "").trim().toLowerCase()

    if (!email || !isValidEmail(email))
      return NextResponse.json(
        { success: false, message: "Please enter a valid Google account email." },
        { status: 400 }
      )

    const issued = await issueOtp({
      req,
      email,
      purpose: "google",
      successMessage: `We emailed a verification code to ${email}. Enter it to finish signing in with Google.`,
    })
    if (!issued.ok)
      return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })

    return NextResponse.json({ success: true, message: issued.message })
  } catch (e) {
    console.error("[route] src/app/api/auth/google/start/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not start Google sign-in." }, { status: 500 })
  }
}
