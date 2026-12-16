import { NextResponse } from "next/server"
import fs from "fs"
import path from "path"
import { requireAdmin } from "@/lib/auth"

/**
 * GET /api/boot-log — remote diagnostics for the Embarko runtime.
 *
 * v80 security fix: anonymous callers get ONLY the boot banner line (boot
 * timestamp + versions — exactly what the deploy script's swap check and
 * RESTORE.md DR flow need). The FULL log (DATA_DIR path, seed output with
 * the admin email, runtime stdout/stderr tail) may contain internal detail
 * and is reserved for an authenticated admin session.
 */
export async function GET(req: Request) {
  try {
    const dataDir = process.env.DATA_DIR || "/tmp"
    const logPath = path.join(dataDir, "boot.log")
    const content = fs.existsSync(logPath)
      ? fs.readFileSync(logPath, "utf8")
      : "(no boot.log found — server may have been started without boot.sh)"

    const admin = await requireAdmin(req)
    if (!admin) {
      // First line only: "=== SymptoRoute boot @ <ts> ==="
      const banner = content.split("\n", 1)[0]
      return new NextResponse(banner, {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    }

    return new NextResponse(content, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  } catch (e) {
    console.error("[boot-log]", e)
    return NextResponse.json({ success: false, message: "Could not read boot log." }, { status: 500 })
  }
}
