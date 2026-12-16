import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { slidingWindowAllowed } from "@/lib/rate-limit"
import type { ChatMessage, SymptomAnalysis } from "@/lib/types"

// GET /api/chat/messages  — list the current user's conversation history
// (newest-first becomes oldest-first on the client so the chat reads top→bottom)
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    const rows = await db.chatMessage.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
    })

    const messages: ChatMessage[] = rows.map((r) => {
      let analysis: SymptomAnalysis | undefined
      if (r.analysis) {
        try {
          analysis = JSON.parse(r.analysis) as SymptomAnalysis
        } catch {
          analysis = undefined
        }
      }
      return {
        id: r.id,
        role: r.role === "ai" ? "ai" : "user",
        text: r.text || undefined,
        analysis: analysis ?? undefined,
        createdAt: r.createdAt.toISOString(),
      }
    })

    return NextResponse.json({ success: true, messages })
  } catch (e) {
    console.error("[chat/messages GET]", e)
    return NextResponse.json({ success: false, message: "Could not load chat history.", messages: [] }, { status: 500 })
  }
}

// POST /api/chat/messages  — persist a single chat message (user or AI)
// body: { role: "user"|"ai", text?: string, analysis?: SymptomAnalysis }
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    const body = await req.json().catch(() => null)
    const role = body?.role === "ai" ? "ai" : "user"
    const text = String(body?.text ?? "").slice(0, 4000)
    const analysis = body?.analysis ? JSON.stringify(body.analysis).slice(0, 32000) : ""

    // Don't persist empty messages.
    if (!text && !analysis)
      return NextResponse.json({ success: false, message: "Empty message." }, { status: 400 })

    // v80: per-user write budget — chat persistence is bound (60/min),
    // so a scripted loop cannot grow the shared SQLite file without limit.
    if (!slidingWindowAllowed(`chatmsg:${user.id}`, 60, 60 * 1000))
      return NextResponse.json(
        { success: false, message: "You're sending messages too quickly. Please slow down." },
        { status: 429 }
      )

    const created = await db.chatMessage.create({
      data: { userId: user.id, role, text, analysis },
    })

    return NextResponse.json({ success: true, id: created.id })
  } catch (e) {
    console.error("[chat/messages POST]", e)
    return NextResponse.json({ success: false, message: "Could not save message." }, { status: 500 })
  }
}
