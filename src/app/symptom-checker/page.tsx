"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAppStore } from "@/store/app-store"

/**
 * Direct-URL entry point for the AI Symptom Checker view.
 *
 * (v77 Gemini live report: typing /symptom-checker in the address bar returned
 * 404 because the checker is a client-side SPA view — the navbar button calls
 * go("symptom-checker") without ever touching the URL.) This real route boots
 * the checker view and then returns to the single / route so every in-app
 * navigation afterwards keeps working exactly as before — same pattern as
 * /all-doctors, /doctor and /admin.
 */
export default function SymptomCheckerPage() {
  const go = useAppStore((s) => s.go)
  const router = useRouter()

  useEffect(() => {
    go("symptom-checker")
    router.replace("/")
  }, [go, router])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
        role="status"
        aria-label="Loading AI symptom checker"
      />
      <p className="text-sm text-muted-foreground">Loading AI symptom checker…</p>
    </div>
  )
}
