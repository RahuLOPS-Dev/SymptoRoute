"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAppStore } from "@/store/app-store"

/**
 * Direct-URL entry point for the doctor panel.
 *
 * (Live-audit report: typing /doctor in the address bar returned 404 because
 * the panel is a client-side SPA view — the navbar button calls
 * go("doctor-panel") without ever touching the URL.) This real route boots the
 * doctor panel view and then returns to the single / route so every in-app
 * navigation afterwards keeps working exactly as before — same pattern as
 * /all-doctors. The panel itself handles doctor auth (login screen when no
 * doctor session exists).
 */
export default function DoctorPage() {
  const go = useAppStore((s) => s.go)
  const router = useRouter()

  useEffect(() => {
    go("doctor-panel")
    router.replace("/")
  }, [go, router])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
        role="status"
        aria-label="Loading doctor panel"
      />
      <p className="text-sm text-muted-foreground">Loading doctor panel…</p>
    </div>
  )
}
