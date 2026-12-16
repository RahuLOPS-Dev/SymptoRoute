import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/auth"
import { getMailStatus } from "@/lib/mailer"
import { getGoogleClientStatus, isValidGoogleClientId } from "@/lib/google"

/**
 * Admin settings — OTP email delivery (AppConfig key "smtp") and the
 * Google sign-in client ID (AppConfig key "google_client_id", v57).
 *
 * GET  — current status: which delivery layer is active + the saved SMTP
 *        config (masked — the password is never returned) + the active
 *        Google client ID and where it came from.
 * PUT  — SMTP: { host, port, user, pass, from } to save, or { clear: true }
 *        to remove. An empty `pass` on update keeps the previously saved one.
 *        Google: { googleClientId: "…apps.googleusercontent.com" } to save
 *        (activates the REAL Google button on the login page) or
 *        { clearGoogle: true } / an empty string to remove. The two forms
 *        are independent — the panel can update either alone.
 * Admin-only (requireAdmin → 401/403).
 */
export async function GET(req: Request) {
  const admin = await requireAdmin(req)
  if (!admin)
    return NextResponse.json(
      { success: false, message: "Admin access required." },
      { status: 403 }
    )
  const status = await getMailStatus()
  const google = await getGoogleClientStatus()
  return NextResponse.json({
    success: true,
    ...status,
    googleClientId: google.clientId,
    googleSource: google.source,
  })
}

export async function PUT(req: Request) {
  const admin = await requireAdmin(req)
  if (!admin)
    return NextResponse.json(
      { success: false, message: "Admin access required." },
      { status: 403 }
    )
  try {
    const body = await req.json().catch(() => null)

    // ── Google sign-in client ID (independent of the SMTP form) ──────────
    let googleMessage: string | null = null
    if (body?.clearGoogle === true || typeof body?.googleClientId === "string") {
      const v = String(body.googleClientId ?? "").trim()
      if (body.clearGoogle === true || v === "") {
        await db.appConfig.deleteMany({ where: { key: "google_client_id" } })
        googleMessage = "Google sign-in removed — the button asks for the email again."
      } else {
        if (!isValidGoogleClientId(v))
          return NextResponse.json(
            {
              success: false,
              message:
                "That doesn't look like a Google OAuth client ID — it ends with .apps.googleusercontent.com.",
            },
            { status: 400 }
          )
        await db.appConfig.upsert({
          where: { key: "google_client_id" },
          update: { value: v },
          create: { key: "google_client_id", value: v },
        })
        googleMessage =
          "Google client ID saved — the login page's Google button now opens Google's account picker."
      }
    }

    // ── SMTP (unchanged semantics; skipped when no SMTP fields arrive) ──
    const wantsSmtp =
      body?.clear === true ||
      Boolean(String(body?.host ?? "").trim()) ||
      Boolean(String(body?.user ?? "").trim())

    if (!wantsSmtp) {
      return NextResponse.json({
        success: true,
        message: googleMessage ?? "Nothing to update.",
      })
    }

    if (body?.clear) {
      await db.appConfig.deleteMany({ where: { key: "smtp" } })
      return NextResponse.json({
        success: true,
        message: ["SMTP settings removed.", googleMessage].filter(Boolean).join(" "),
      })
    }

    const host = String(body?.host ?? "").trim()
    const port = Number(body?.port) || 587
    const user = String(body?.user ?? "").trim()
    const from = String(body?.from ?? "").trim() || user
    let pass = String(body?.pass ?? "")

    if (!host || !user)
      return NextResponse.json(
        { success: false, message: "SMTP host and username are required." },
        { status: 400 }
      )
    if (port < 1 || port > 65535)
      return NextResponse.json(
        { success: false, message: "Port must be between 1 and 65535." },
        { status: 400 }
      )

    // Empty password on update = keep the saved one (so the panel can edit
    // the host/from without re-entering the secret).
    if (!pass) {
      const existing = await db.appConfig.findUnique({ where: { key: "smtp" } })
      if (existing) {
        try {
          pass = String((JSON.parse(existing.value) as { pass?: string }).pass ?? "")
        } catch {
          pass = ""
        }
      }
    }
    if (!pass)
      return NextResponse.json(
        { success: false, message: "SMTP password is required." },
        { status: 400 }
      )

    await db.appConfig.upsert({
      where: { key: "smtp" },
      update: { value: JSON.stringify({ host, port, user, pass, from }) },
      create: { key: "smtp", value: JSON.stringify({ host, port, user, pass, from }) },
    })

    return NextResponse.json({
      success: true,
      message: [
        `SMTP settings saved — login codes will be sent via ${host}.`,
        googleMessage,
      ]
        .filter(Boolean)
        .join(" "),
    })
  } catch (e) {
    console.error("[route] src/app/api/admin/settings/route.ts", e)
    return NextResponse.json({ success: false, message: "Could not save settings." }, { status: 500 })
  }
}
