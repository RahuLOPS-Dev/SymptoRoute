import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"

// DELETE /api/chat/clear  — wipe the current user's chat history
export async function DELETE(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user)
      return NextResponse.json({ success: false, message: "Not authenticated." }, { status: 401 })

    await db.chatMessage.deleteMany({ where: { userId: user.id } })
    return NextResponse.json({ success: true, message: "Chat history cleared." })
  } catch (e) {
    console.error("[chat/clear]", e)
    return NextResponse.json({ success: false, message: "Could not clear chat history." }, { status: 500 })
  }
}

// POST also works (some clients find DELETE awkward)
export async function POST(req: Request) {
  return DELETE(req)
}
