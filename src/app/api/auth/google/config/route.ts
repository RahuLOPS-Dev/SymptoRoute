import { NextResponse } from "next/server"
import { getGoogleClientStatus } from "@/lib/google"

/**
 * GET /api/auth/google/config — is the REAL Google Identity Services flow
 * available on this deployment?
 *
 * The login page uses this to decide between the official Google button
 * (click → Google's account picker → signed ID token) and the manual
 * Google-email dialog. OAuth client IDs are public by design — they are
 * embedded in the HTML of every site offering Google sign-in — so handing
 * ours to the browser is safe; the security check happens server-side in
 * /api/auth/google (signature + audience verification).
 */
export async function GET() {
  const { clientId } = await getGoogleClientStatus()
  return NextResponse.json({
    success: true,
    configured: Boolean(clientId),
    clientId: clientId ?? null,
  })
}
