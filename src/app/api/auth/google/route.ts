import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getGoogleClientStatus, verifyGoogleIdToken } from "@/lib/google"
import { issueOtp } from "@/lib/otp-service"

/**
 * POST /api/auth/google  { credential } — step 1 of the REAL Google
 * sign-in (Google Identity Services).
 *
 * The browser-side Google button (Google's account picker — FedCM sheet or
 * accounts.google.com popup) returns a signed ID token after the user
 * picks their account. This route cryptographically verifies that token
 * (Google's JWKS + issuer + OUR audience — see src/lib/google.ts), refuses
 * admin addresses, then emails the 6-digit code that finishes the sign-in
 * (purpose "google"). No session is issued here: the OTP step
 * /api/auth/google/verify applies to EVERY Google sign-in, exactly like
 * all other paths.
 *
 * The verified Google profile (name + photo) rides in the pending OTP row
 * so verify can create a new account with the user's real Google identity.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const credential = String(body?.credential ?? "")

    // Cheap shape gate before the crypto layer: a JWS is header.payload.signature.
    if (!credential || credential.length > 4096 || credential.split(".").length !== 3) {
      return NextResponse.json(
        { success: false, message: "Google sign-in could not be completed. Please try again." },
        { status: 400 }
      )
    }

    const { clientId } = await getGoogleClientStatus()
    if (!clientId) {
      return NextResponse.json(
        {
          success: false,
          message: "Google sign-in isn't configured on this deployment yet. Use another sign-in method.",
        },
        { status: 503 }
      )
    }

    const result = await verifyGoogleIdToken(credential, clientId)
    if (!result.ok) {
      return NextResponse.json({ success: false, message: result.message }, { status: 401 })
    }

    const { email, name, picture } = result.profile

    // Admin addresses never sign in through Google (admin = password-only
    // trust root — same rule as every other patient flow).
    const existing = await db.user.findUnique({ where: { email } })
    if (existing?.role === "admin") {
      return NextResponse.json(
        { success: false, message: "Admin accounts must use the admin password login." },
        { status: 403 }
      )
    }

    const issued = await issueOtp({
      req,
      email,
      purpose: "google",
      name: name || undefined,
      meta: { name, picture },
      successMessage: `We emailed a verification code to ${email}. Enter it to finish signing in with Google.`,
    })
    if (!issued.ok) {
      return NextResponse.json({ success: false, message: issued.message }, { status: issued.status })
    }

    return NextResponse.json({
      success: true,
      email,
      message: issued.message,
    })
  } catch (e) {
    console.error("[route] src/app/api/auth/google/route.ts", e)
    return NextResponse.json({ success: false, message: "Google sign-in failed." }, { status: 500 })
  }
}
