"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAppStore } from "@/store/app-store"

/**
 * Direct-URL entry point for the admin panel.
 *
 * (Live-audit report: typing /admin in the address bar returned 404 because
 * the panel is a client-side SPA view.) This real route boots the admin panel
 * view and then returns to the single / route so every in-app navigation
 * afterwards keeps working exactly as before — same pattern as /all-doctors.
 * The panel itself handles admin auth (login screen when no admin session
 * exists), so this URL is safe to expose publicly.
 */
export default function AdminPage() {
  const go = useAppStore((s) => s.go)
  const router = useRouter()

  useEffect(() => {
    go("admin-panel")
    router.replace("/")
  }, [go, router])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
        role="status"
        aria-label="Loading admin panel"
      />
      <p className="text-sm text-muted-foreground">Loading admin panel…</p>
    </div>
  )
}
