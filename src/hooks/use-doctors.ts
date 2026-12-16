"use client"

import { useEffect, useState } from "react"
import { api } from "@/lib/api"
import type { PublicDoctor } from "@/lib/types"

// Module-level cache so switching views doesn't refetch doctors every time.
let cachedDoctors: PublicDoctor[] | null = null

export function useDoctors() {
  const [doctors, setDoctors] = useState<PublicDoctor[]>(() => cachedDoctors ?? [])
  const [loading, setLoading] = useState(() => !cachedDoctors)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cachedDoctors) return // already initialised from cache
    let active = true
    api
      .listDoctors()
      .then((d) => {
        if (!active) return
        cachedDoctors = d
        setDoctors(d)
        setError(null)
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load doctors."))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [])

  return { doctors, loading, error }
}

export function clearDoctorsCache() {
  cachedDoctors = null
}
