import { NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { db } from "@/lib/db"
import { requireAdmin, hashPassword } from "@/lib/auth"
import { doctorStatus } from "@/lib/availability"

const SPECIALITIES = [
  "General physician",
  "Gynecologist",
  "Dermatologists",
  "Gastroenterologist",
  "Cardiologist",
  "Neurologist",
  "Pulmonologist",
  "Endocrinologist",
  "Orthopedist",
  "Rheumatologist",
  "ENT Specialist",
  "Urologist",
  "General Surgeon",
  "Vascular Surgeon",
  "Infectious Disease Specialist",
  "Pediatricians",
  "Oncologist",
  "Ophthalmologist",
  "Psychiatrist",
  "Dentist",
] as const

/**
 * GET /api/admin/doctors  — full doctor roster for the admin table.
 *
 * The password hash is NEVER returned. Instead we return a flag
 * `passwordKind: "(hash)" | "(legacy)"` — "(legacy)" rows are plaintext
 * leftovers that the boot-time seed migration rewrites to scrypt hashes
 * (v80: the login route refuses plaintext rows outright).
 *
 * Auth: admin only (403 otherwise).
 */
export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const rows = await db.doctor.findMany({ orderBy: { createdAt: "asc" } })
    const doctors = rows.map((d) => {
      const status = doctorStatus(d.workingHours, d.available, d.paused, d.approved)
      return {
        id: d.id,
        name: d.name,
        email: d.email,
        speciality: d.speciality,
        degree: d.degree,
        experience: d.experience,
        about: d.about,
        fees: d.fees,
        address1: d.address1,
        address2: d.address2,
        image: d.image,
        available: d.available,
        approved: d.approved,
        paused: d.paused,
        workingHours: d.workingHours,
        statusLabel: status.label,
        statusTone: status.tone,
        passwordKind: d.password.includes(":") ? "(hash)" : "(legacy)",
        createdAt: d.createdAt.toISOString(),
      }
    })
    return NextResponse.json({ success: true, doctors, specialities: [...SPECIALITIES] })
  } catch (e) {
    console.error("[admin/doctors GET]", e)
    return NextResponse.json({ success: false, message: "Could not load doctors." }, { status: 500 })
  }
}

/**
 * POST /api/admin/doctors  — add a new doctor.
 *
 * New doctors are created with:
 *   approved: false     (admin must explicitly approve)
 *   available: true     (will show as "Offline" until approved anyway)
 *   paused: false
 *
 * Auth: admin only (403 otherwise).
 */
export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const body = await req.json().catch(() => null)
    const name = String(body?.name ?? "").trim()
    const email = String(body?.email ?? "").trim().toLowerCase()
    const speciality = String(body?.speciality ?? "").trim()
    const degree = String(body?.degree ?? "").trim()
    const experience = Number(body?.experience ?? 0)
    const fees = Number(body?.fees ?? 0)
    const about = String(body?.about ?? "").trim()
    const address1 = String(body?.address1 ?? "").trim()
    const address2 = String(body?.address2 ?? "").trim()
    const workingHours = String(body?.workingHours ?? "10:00-19:00;1,2,3,4,5,6").trim()
    const image = String(body?.image ?? "/doctors/doc1.png").trim()
    const password = String(body?.password ?? "").trim()

    if (!name || !email || !speciality)
      return NextResponse.json(
        { success: false, message: "Name, email and speciality are required." },
        { status: 400 }
      )

    if (!SPECIALITIES.includes(speciality as (typeof SPECIALITIES)[number]))
      return NextResponse.json(
        { success: false, message: `Unknown speciality: ${speciality}` },
        { status: 400 }
      )

    const existing = await db.doctor.findUnique({ where: { email } })
    if (existing)
      return NextResponse.json(
        { success: false, message: "A doctor with that email already exists." },
        { status: 409 }
      )

    // v80 security fix: a blank password NEVER becomes a shared constant.
    // A crypto-random initial password is generated, stored hashed, and
    // returned ONCE so the admin can hand it to the doctor.
    let initialPassword = ""
    if (password) {
      if (password.length < 8)
        return NextResponse.json(
          { success: false, message: "Password needs at least 8 characters." },
          { status: 400 }
        )
    } else {
      initialPassword = randomBytes(12).toString("hex")
    }
    const storedPassword = hashPassword(password || initialPassword)

    const doctor = await db.doctor.create({
      data: {
        name,
        email,
        speciality,
        degree,
        experience: isNaN(experience) ? 0 : experience,
        about,
        fees: isNaN(fees) ? 0 : fees,
        address1,
        address2,
        workingHours,
        image,
        password: storedPassword,
        available: true,
        approved: false,
        paused: false,
        slotsBooked: "{}",
      },
    })

    return NextResponse.json({
      success: true,
      message: initialPassword
        ? `Doctor added with initial password ${initialPassword} — share it securely now; it is shown only once.`
        : "Doctor added. Mark them as approved to list them publicly.",
      doctorId: doctor.id,
    })
  } catch (e) {
    console.error("[admin/doctors POST]", e)
    return NextResponse.json({ success: false, message: "Could not add doctor." }, { status: 500 })
  }
}
