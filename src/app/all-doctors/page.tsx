"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAppStore } from "@/store/app-store"

/**
 * Direct-URL entry point for the "All Doctors" SPA view.
 *
 * (Round-4 Gemini live report, Bug C: typing /all-doctors in the address bar
 * returned 404, because the whole app is a single-route SPA driven by the
 * zustand view store — the footer/navbar buttons call go("doctors") without
 * ever touching the URL.) This real route boots the doctors view and then
 * returns to the single / route so every in-app navigation afterwards keeps
 * working exactly as before: no URL/view mismatch, no duplicated shell.
 */
export default function AllDoctorsPage() {
  const go = useAppStore((s) => s.go)
  const router = useRouter()

  useEffect(() => {
    // Direct entry must show the FULL list — clear any speciality filter a
    // previous session left persisted in localStorage.
    useAppStore.setState({ selectedSpeciality: null })
    go("doctors")
    router.replace("/")
  }, [go, router])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
        role="status"
        aria-label="Loading all doctors"
      />
      <p className="text-sm text-muted-foreground">Loading all doctors…</p>
    </div>
  )
}
