import { db } from "@/lib/db"
import { cookies } from "next/headers"
import { randomBytes, scryptSync, timingSafeEqual, createHmac, createHash } from "crypto"
import type { UserProfile } from "@/lib/types"

/**
 * Lightweight session-based auth.
 * The frontend stores a session token (created at login/register) in
 * localStorage and sends it back via the `token` header or `Authorization`.
 * We look it up in the Session table to resolve the current user.
 *
 * Two extra auth layers live here:
 *   - requireAdmin:    gates the admin API routes (user.role === "admin")
 *   - doctor tokens:   HMAC-signed `doc.<id>.<sig>` tokens for the doctor panel
 */

const BEARER_PREFIX = "Bearer "
// Missing secret must fail with a CLEAR error, not a raw crypto crash
// ("key argument must be of type string"). Kept lazy so the app still boots
// for routes that never touch doctor tokens.
function doctorSecret(): string {
  if (!process.env.DOCTOR_SESSION_SECRET) {
    throw new Error(
      "DOCTOR_SESSION_SECRET is not set — doctor-panel tokens cannot be signed. " +
        "Add it to .env (see .env.example)."
    )
  }
  return process.env.DOCTOR_SESSION_SECRET
}

export async function getTokenFromRequest(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization") || req.headers.get("Authorization")
  if (auth?.startsWith(BEARER_PREFIX)) return auth.slice(BEARER_PREFIX.length).trim()
  const tokenHeader = req.headers.get("token")
  if (tokenHeader) return tokenHeader.trim()
  // also accept cookie
  const cookieStore = await cookies()
  return cookieStore.get("prescripto_token")?.value ?? null
}

/**
 * Session tokens are stored hashed at rest (v80): a DB leak must not turn
 * into mass account takeover. The lookup hashes the presented token with
 * SHA-256 and matches that.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export async function getCurrentUser(req: Request): Promise<UserProfile | null> {
  const token = await getTokenFromRequest(req)
  if (!token) return null
  const session = await db.session.findUnique({
    where: { token: hashSessionToken(token) },
    include: { user: true },
  })
  // v80: expiry is enforced on every read — a session row past its
  // expiresAt is dead, whatever the token table still holds.
  if (!session || session.expiresAt.getTime() <= Date.now()) return null
  const u = session.user
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    dob: u.dob,
    gender: u.gender,
    address1: u.address1,
    address2: u.address2,
    age: u.age,
    image: u.image,
    role: u.role,
  }
}

export async function requireUser(req: Request): Promise<UserProfile> {
  const user = await getCurrentUser(req)
  if (!user) throw new Error("Authentication required. Please log in.")
  return user
}

/**
 * Return the current user ONLY if they have the "admin" role.
 * Returns null otherwise — callers should respond with a 403.
 */
export async function requireAdmin(req: Request): Promise<UserProfile | null> {
  const user = await getCurrentUser(req)
  if (!user) return null
  if (user.role !== "admin") return null
  return user
}

// ---------- password hashing with Node's built-in crypto (scrypt) ----------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":")
  if (!salt || !hash) return false
  const hashBuf = Buffer.from(hash, "hex")
  const testBuf = scryptSync(password, salt, 64)
  return hashBuf.length === testBuf.length && timingSafeEqual(hashBuf, testBuf)
}

// ---------- doctor HMAC token (`doc.<id>.<iat>.<sig>`) ----------

/**
 * Sign a doctor session token of the form `doc.<doctorId>.<iat>.<sig>` where
 * `<sig>` is the first 32 hex chars of HMAC-SHA256(secret, "<id>.<iat>.<ver>").
 * Stateless, but v80 adds the two guarantees the old `doc.<id>.<sig>` lacked:
 *   - <iat> (issued-at, unix seconds): verifyDoctorToken rejects tokens older
 *     than DOCTOR_TOKEN_TTL_SECONDS, so a leaked token ages out.
 *   - <ver> (Doctor.tokenVersion): bumping the version on a password change
 *     revokes every previously issued token for that doctor.
 * Tokens issued before v80 (without <iat>) are rejected — doctors simply
 * log in again once.
 */
const DOCTOR_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60 // 7 days

export function signDoctorToken(doctorId: string, tokenVersion = 0): string {
  const iat = Math.floor(Date.now() / 1000)
  const sig = createHmac("sha256", doctorSecret())
    .update(`${doctorId}.${iat}.${tokenVersion}`)
    .digest("hex")
    .slice(0, 32)
  return `doc.${doctorId}.${iat}.${sig}`
}

export function verifyDoctorToken(token: string): { doctorId: string; iat: number } | null {
  if (!token || !token.startsWith("doc.")) return null
  const rest = token.slice(4) // strip "doc."
  const parts = rest.split(".")
  if (parts.length !== 3) return null
  const [doctorId, iatRaw, sig] = parts
  const iat = Number(iatRaw)
  if (!doctorId || !/\d+/.test(iatRaw) || !Number.isFinite(iat) || sig.length !== 32) return null
  if (Date.now() / 1000 - iat > DOCTOR_TOKEN_TTL_SECONDS) return null
  return { doctorId, iat }
}

/** Constant-time HMAC check of a doctor token against a tokenVersion. */
function doctorSigMatches(doctorId: string, iat: number, tokenVersion: number, sig: string): boolean {
  const expected = createHmac("sha256", doctorSecret())
    .update(`${doctorId}.${iat}.${tokenVersion}`)
    .digest("hex")
    .slice(0, 32)
  try {
    return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"))
  } catch {
    return false
  }
}

/**
 * Resolve the logged-in doctor from a request. Returns the full Doctor
 * row (with all fields) or null if the token is missing/invalid/stale.
 *
 * Used by every `/api/doctor/*` route as the auth gate.
 */
export async function getDoctorFromRequest(req: Request) {
  const auth = req.headers.get("authorization") || req.headers.get("Authorization")
  const tokenHeader = req.headers.get("token")
  let token: string | null = null
  if (auth?.startsWith(BEARER_PREFIX)) token = auth.slice(BEARER_PREFIX.length).trim()
  else if (tokenHeader) token = tokenHeader.trim()
  if (!token) return null
  const parsed = verifyDoctorToken(token)
  if (!parsed) return null
  const doctor = await db.doctor.findUnique({ where: { id: parsed.doctorId } })
  if (!doctor) return null
  // v80: token must be signed for the CURRENT tokenVersion — a password
  // change (admin panel) invalidates every previously issued token.
  const tokenVersion = doctor.tokenVersion ?? 0
  const sig = token.split(".").pop() ?? ""
  if (!doctorSigMatches(parsed.doctorId, parsed.iat, tokenVersion, sig)) return null
  return doctor
}

// ---------- doctor <-> publicDoctor mapping ----------

type DoctorRow = {
  id: string
  name: string
  email: string
  speciality: string
  degree: string
  experience: number
  about: string
  fees: number
  address1: string
  address2: string
  image: string
  available: boolean
  slotsBooked: string
  workingHours?: string | null
  paused?: boolean
  approved?: boolean
}

type PublicDoctor = {
  id: string
  name: string
  speciality: string
  degree: string
  experience: number
  about: string
  fees: number
  address1: string
  address2: string
  image: string
  available: boolean
  slotsBooked: Record<string, string[]>
  workingHours: string
  paused: boolean
  approved: boolean
}

export function toPublicDoctor(d: DoctorRow): PublicDoctor {
  let slotsBooked: Record<string, string[]> = {}
  try {
    slotsBooked = d.slotsBooked ? JSON.parse(d.slotsBooked) : {}
  } catch {
    slotsBooked = {}
  }
  return {
    id: d.id,
    name: d.name,
    speciality: d.speciality,
    degree: d.degree,
    experience: d.experience,
    about: d.about,
    fees: d.fees,
    address1: d.address1,
    address2: d.address2,
    image: d.image,
    available: d.available,
    slotsBooked,
    workingHours: d.workingHours ?? "10:00-19:00;1,2,3,4,5,6",
    paused: d.paused ?? false,
    approved: d.approved ?? true,
  }
}
