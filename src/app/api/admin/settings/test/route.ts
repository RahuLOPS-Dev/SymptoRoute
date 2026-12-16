import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/auth"
import { sendMail } from "@/lib/mailer"

/**
 * POST /api/admin/settings/test  { to }
 *
 * Sends a test email through the current delivery chain so the admin can
 * verify the SMTP settings (and see the underlying error if they're wrong)
 * before relying on OTP login. Admin-only.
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
    const to = String(body?.to ?? "").trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to))
      return NextResponse.json(
        { success: false, message: "Enter a valid email address to send the test to." },
        { status: 400 }
      )

    const result = await sendMail(
      to,
      "SymptoRoute test email",
      "This is a test email from SymptoRoute. If you received it, OTP login codes will reach this address too.",
      `<div style="font-family:system-ui,sans-serif;padding:20px">
         <h2 style="margin:0 0 8px">SymptoRoute test email</h2>
         <p style="margin:0;color:#52525b">This is a test email from SymptoRoute. If you received it, OTP login codes will reach this address too.</p>
       </div>`
    )

    if (!result.ok)
      return NextResponse.json(
        {
          success: false,
          message: `Test email failed: ${result.error ?? "unknown error"}`,
        },
        { status: 502 }
      )

    return NextResponse.json({
      success: true,
      message: `Test email sent to ${to} (via ${result.method}). Check the inbox — and the spam folder.`,
    })
  } catch (e) {
    console.error("[route] src/app/api/admin/settings/test/route.ts", e)
    return NextResponse.json({ success: false, message: "Test send failed." }, { status: 500 })
  }
}
