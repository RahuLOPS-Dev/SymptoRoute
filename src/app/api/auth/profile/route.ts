import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import type { UserProfile } from "@/lib/types"

// GET /api/auth/profile  — current user profile
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })
    return NextResponse.json({ success: true, user })
  } catch (e) {
    console.error("[auth/profile GET]", e)
    return NextResponse.json({ success: false, message: "Failed to load profile." }, { status: 500 })
  }
}

// ── Profile photo validation ─────────────────────────────────────────────────
// Accepted formats:
//   1. ""                          → remove the photo
//   2. "data:image/xxx;base64,..." → self-contained photo uploaded from the
//      profile page (already resized + compressed client-side, so it stays
//      well under the cap). Base64 charset + total length are validated.
//   3. "https://..."               → external avatar URL (e.g. a Google
//      profile picture), capped at a sane length.
const MAX_DATA_URL = 1_200_000 // ≈ 900 KB binary once base64-decoded
const MAX_HTTP_URL = 600

const DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

function validateImage(raw: unknown): { ok: true; image: string } | { ok: false; message: string } {
  const image = typeof raw === "string" ? raw.trim() : ""
  if (image === "") return { ok: true, image: "" }
  if (image.startsWith("data:")) {
    if (!DATA_URL_RE.test(image))
      return { ok: false, message: "Unsupported photo format. Please use a PNG, JPG, WEBP or GIF image." }
    if (image.length > MAX_DATA_URL)
      return { ok: false, message: "That photo is too large. Please try a smaller image." }
    return { ok: true, image }
  }
  if (/^https:\/\//i.test(image)) {
    if (image.length > MAX_HTTP_URL)
      return { ok: false, message: "That photo URL is too long." }
    return { ok: true, image }
  }
  return { ok: false, message: "Invalid photo data." }
}

// POST /api/auth/profile  — update profile (info + photo)
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    const body = await req.json().catch(() => null)
    const name = String(body?.name ?? "").trim()
    const phone = String(body?.phone ?? "").trim()
    const dob = String(body?.dob ?? "Not Selected").trim()
    const gender = String(body?.gender ?? "Not Selected").trim()
    const ageRaw = String(body?.age ?? "").trim()
    const address1 = String(body?.address1 ?? "").trim()
    const address2 = String(body?.address2 ?? "").trim()

    if (!name)
      return NextResponse.json({ success: false, message: "Name is required." }, { status: 400 })

    // v80: length caps on every free-text field — a profile row must not
    // become a multi-megabyte storage write per account.
    const cap = (v: string, max: number, label: string) =>
      v.length > max ? { ok: false as const, message: `${label} is too long (max ${max} characters).` } : { ok: true as const }
    for (const [value, max, label] of [
      [name, 80, "Name"],
      [phone, 20, "Phone"],
      [dob, 12, "Date of birth"],
      [gender, 24, "Gender"],
      [address1, 200, "Address line 1"],
      [address2, 200, "Address line 2"],
    ] as const) {
      const c = cap(value, max, label)
      if (!c.ok) return NextResponse.json({ success: false, message: c.message }, { status: 400 })
    }

    // Age: "" / "Not Selected" clears it; otherwise an integer 1–120.
    let age = "Not Selected"
    if (ageRaw !== "" && ageRaw !== "Not Selected") {
      const n = Number(ageRaw)
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return NextResponse.json({ success: false, message: "Please enter a valid age between 1 and 120." }, { status: 400 })
      age = ageRaw
    }

    // `image` is optional on the payload: absent → keep the current photo,
    // "" → remove it, data/https URL → replace it.
    let image: string
    if (body && typeof body === "object" && "image" in body) {
      const checked = validateImage(body.image)
      if (!checked.ok)
        return NextResponse.json({ success: false, message: checked.message }, { status: 400 })
      image = checked.image
    } else {
      image = (await db.user.findUnique({ where: { id: user.id } }))?.image ?? ""
    }

    const updated = await db.user.update({
      where: { id: user.id },
      data: { name, phone, dob, gender, age, address1, address2, image },
    })

    const profile: UserProfile = {
      id: updated.id, name: updated.name, email: updated.email,
      phone: updated.phone, dob: updated.dob, gender: updated.gender,
      address1: updated.address1, address2: updated.address2,
      age: updated.age,
      image: updated.image,
      role: updated.role,
    }

    return NextResponse.json({ success: true, message: "Profile saved.", user: profile })
  } catch (e) {
    console.error("[auth/profile POST]", e)
    return NextResponse.json({ success: false, message: "Could not save profile." }, { status: 500 })
  }
}
