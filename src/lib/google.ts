import { createRemoteJWKSet, jwtVerify } from "jose"
import { db } from "@/lib/db"

/**
 * Google Identity Services (GIS) support — the REAL Google sign-in (v57).
 *
 * "Continue with Google" opens Google's own account picker (FedCM sheet /
 * accounts.google.com popup). When the user picks an account, the browser
 * hands us a signed ID token (JWT). That token — never a bare email — is
 * the input to /api/auth/google, which verifies it here before any OTP is
 * mailed. The emailed code still finishes every sign-in (owner directive:
 * every path stays OTP-verified).
 *
 * Client IDs are PUBLIC identifiers (they ship in the HTML of every site
 * that offers Google sign-in); no client secret is involved in the
 * ID-token flow — security comes from verifying the JWT signature against
 * Google's public JWKS + pinning issuer and OUR audience.
 */

/** Shape of a web-application OAuth client ID: <project>-<hash>.apps.googleusercontent.com */
const CLIENT_ID_RE = /^[0-9A-Za-z._-]{6,}\.apps\.googleusercontent\.com$/

export function isValidGoogleClientId(id: string): boolean {
  const v = id.trim()
  return v.length >= 20 && v.length <= 200 && CLIENT_ID_RE.test(v)
}

export type GoogleClientStatus = {
  clientId: string | null
  /** Where the active ID came from — the admin panel (DB) wins over env. */
  source: "admin" | "env" | null
}

/**
 * Resolve the Google OAuth client ID: AppConfig "google_client_id" (saved
 * from Admin → Settings, survives redeploys) first, then GOOGLE_CLIENT_ID
 * from the environment. Returns clientId: null when neither is set — the
 * login page then falls back to the manual Google-email dialog.
 */
export async function getGoogleClientStatus(): Promise<GoogleClientStatus> {
  try {
    const row = await db.appConfig.findUnique({ where: { key: "google_client_id" } })
    const v = (row?.value ?? "").trim()
    if (v && CLIENT_ID_RE.test(v)) return { clientId: v, source: "admin" }
  } catch {
    // DB hiccup (e.g. during boot races) — fall through to the env layer.
  }
  const envId = (process.env.GOOGLE_CLIENT_ID ?? "").trim()
  if (envId && CLIENT_ID_RE.test(envId)) return { clientId: envId, source: "env" }
  return { clientId: null, source: null }
}

/** Google's rotating public signing keys (cached by jose, 5-min cooldown). */
const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"))

export type GoogleProfile = {
  email: string
  name: string
  picture: string | null
}

export type GoogleVerifyResult =
  | { ok: true; profile: GoogleProfile }
  | { ok: false; message: string }

/**
 * Cryptographically verify a Google ID token: signature (JWKS), issuer and
 * audience (OUR client ID — tokens minted for a different app are rejected)
 * plus expiry/nbf via jose. Extracts the verified profile for account
 * creation.
 */
export async function verifyGoogleIdToken(
  credential: string,
  clientId: string
): Promise<GoogleVerifyResult> {
  try {
    const { payload } = await jwtVerify(credential, JWKS, {
      algorithms: ["RS256"],
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: clientId,
    })

    const email =
      typeof payload.email === "string" ? payload.email.trim().toLowerCase() : ""
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return {
        ok: false,
        message: "Your Google account didn't share an email address. Please pick another account.",
      }
    }

    const verified = payload.email_verified === true || payload.email_verified === "true"
    if (!verified) {
      return {
        ok: false,
        message: "Your Google account's email isn't verified. Please verify it with Google first.",
      }
    }

    const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 80) : ""
    const pictureRaw = typeof payload.picture === "string" ? payload.picture.trim() : ""

    return {
      ok: true,
      profile: { email, name, picture: normalizeGoogleAvatar(pictureRaw) },
    }
  } catch {
    // Bad signature, wrong audience, expired token, malformed JWT, or the
    // JWKS fetch failed — all collapse to one generic, non-leaky message.
    return {
      ok: false,
      message: "We couldn't verify your Google sign-in. Please try again.",
    }
  }
}

/**
 * Google ID-token avatars arrive as ~96px thumbnails (`…=s96-c`). When the
 * URL is a googleusercontent one, ask for the 512px rendition so profile
 * photos aren't blurry. Non-https or over the 600-char profile limit →
 * dropped (the /api/auth/profile rules apply).
 */
function normalizeGoogleAvatar(url: string): string | null {
  if (!url || url.length > 600 || !/^https:\/\//i.test(url)) return null
  try {
    const host = new URL(url).hostname
    if (!/(^|\.)googleusercontent\.com$/i.test(host)) return url
    const sized = url.replace(/=s\d{2,4}(-c)?$/, "=s512-c")
    return sized.length <= 600 ? sized : url
  } catch {
    return null
  }
}
