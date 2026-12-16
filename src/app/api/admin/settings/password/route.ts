import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin, hashPassword, verifyPassword } from "@/lib/auth"

/**
 * POST /api/admin/settings/password  { currentPassword, newPassword }
 *
 * Lets the logged-in admin rotate their own password (v64). The seed never
 * overwrites a password set here (see prisma/scripts/seed.ts), so a rotation
 * survives reboots and redeploys.
 *
 * Rules:
 *  - the CURRENT password must be re-entered (session hijack can't silently
 *    take the account)
 *  - the new password needs >= 10 chars
 *  - the retired public fallback and the current password are refused as the
 *    new value
 * Admin-only (requireAdmin → 403).
 */
export async function POST(req: Request) {
  const admin = await requireAdmin(req)
  if (!admin)
    return NextResponse.json(
      { success: false, message: "Admin access required." },
      { status: 403 }
    )
  try {
    const body = await req.json().catch(() => null)
    const currentPassword = String(body?.currentPassword ?? "")
    const newPassword = String(body?.newPassword ?? "")

    if (!currentPassword || !newPassword)
      return NextResponse.json(
        { success: false, message: "Enter your current and the new password." },
        { status: 400 }
      )

    const user = await db.user.findUnique({ where: { id: admin.id } })
    if (!user || !verifyPassword(currentPassword, user.password))
      return NextResponse.json(
        { success: false, message: "Your current password is incorrect." },
        { status: 401 }
      )

    if (newPassword.length < 10)
      return NextResponse.json(
        { success: false, message: "The new password needs at least 10 characters." },
        { status: 400 }
      )
    if (newPassword === currentPassword)
      return NextResponse.json(
        { success: false, message: "The new password must be different from the current one." },
        { status: 400 }
      )
    if (newPassword === "env ADMIN_PASSWORD")
      return NextResponse.json(
        { success: false, message: "That string is publicly known — pick something else." },
        { status: 400 }
      )

    await db.user.update({
      where: { id: admin.id },
      data: { password: hashPassword(newPassword) },
    })

    // v80: a password change revokes every existing session of this admin
    // (stolen tokens must not survive the rotation); the current one too —
    // the admin re-logs in with the new password.
    await db.session.deleteMany({ where: { userId: admin.id } })

    return NextResponse.json({
      success: true,
      message: "Admin password updated — use it on your next login.",
    })
  } catch (e) {
    console.error("[admin/settings/password]", e)
    return NextResponse.json({ success: false, message: "Could not change the password." }, { status: 500 })
  }
}
