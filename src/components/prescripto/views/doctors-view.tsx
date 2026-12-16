"use client"

import { useMemo, useState } from "react"
import { motion } from "framer-motion"
import { LayoutGrid, Search, Stethoscope, X } from "lucide-react"
import { useAppStore } from "@/store/app-store"
import { useDoctors } from "@/hooks/use-doctors"
import { DoctorCard } from "@/components/prescripto/doctor-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const ALL_FILTER = "All"

// Maps a speciality name (as stored in the DB) to its illustrated SVG icon
// shipped in /public/specialities/. Falls back to the Lucide Stethoscope for
// specialities that don't have a dedicated illustration yet.
const SPECIALITY_ICON: Record<string, string> = {
  "General physician": "/specialities/General physician.svg",
  Gynecologist: "/specialities/Gynecologist.svg",
  Dermatologists: "/specialities/Dermatologists.svg",
  Pediatricians: "/specialities/Pediatricians.svg",
  Neurologist: "/specialities/Neurologist.svg",
  Gastroenterologist: "/specialities/Gastroenterologist.svg",
}


export function DoctorsView() {
  const selectedSpeciality = useAppStore((s) => s.selectedSpeciality)
  const { doctors, loading } = useDoctors()

  // Initial filter is seeded from the store (set when navigating from Home's
  // "Find by speciality"); defaults to "All" when nothing is selected.
  const [activeFilter, setActiveFilter] = useState<string>(
    () => selectedSpeciality ?? ALL_FILTER
  )
  // v73: free-text search — with 82 doctors across 7 specialities, finding
  // the one doctor a friend recommended by name needed a search box. Matches
  // name OR speciality, case-insensitive, combined (AND) with the pills.
  const [query, setQuery] = useState("")

  const specialities = useMemo(() => {
    const set = new Set<string>()
    doctors.forEach((d) => set.add(d.speciality))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [doctors])

  const trimmedQuery = query.trim()
  const q = trimmedQuery.toLowerCase()

  const filteredDoctors = useMemo(() => {
    let list = doctors
    if (activeFilter !== ALL_FILTER) {
      list = list.filter((d) => d.speciality === activeFilter)
    }
    if (q) {
      list = list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.speciality.toLowerCase().includes(q)
      )
    }
    return list
  }, [doctors, activeFilter, q])

  const filterButtons = [ALL_FILTER, ...specialities]

  const subtitle = loading
    ? "Loading doctors…"
    : q
      ? `${filteredDoctors.length} of ${doctors.length} doctor${doctors.length === 1 ? "" : "s"} match “${trimmedQuery}”`
      : activeFilter === ALL_FILTER
        ? `${doctors.length} doctor${doctors.length === 1 ? "" : "s"} total`
        : `${filteredDoctors.length} doctor${filteredDoctors.length === 1 ? "" : "s"} in ${activeFilter}`

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Browse through our doctors
        </h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </header>

      {/* ── v73: search box (name or speciality), above the filters ──── */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("")
          }}
          placeholder="Search by doctor name or speciality…"
          aria-label="Search doctors by name or speciality"
          className="h-11 pl-9 pr-9"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* ── Mobile / tablet speciality filter (horizontal pills) ───── */}
      <div
        role="group"
        aria-label="Filter doctors by speciality"
        className="prescripto-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-2 lg:hidden"
      >
        {loading
          ? Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-24 shrink-0 rounded-full" />
            ))
          : filterButtons.map((s) => {
              const active = activeFilter === s
              const icon = s === ALL_FILTER ? null : SPECIALITY_ICON[s]
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setActiveFilter(s)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  {icon && (
                    <img
                      src={icon}
                      alt=""
                      aria-hidden="true"
                      className={cn("h-4 w-4", active && "brightness-0 invert")}
                    />
                  )}
                  {s === ALL_FILTER ? "All specialities" : s}
                </button>
              )
            })}
      </div>

      {/* ── Body: desktop sidebar + doctor grid ────────────────────── */}
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        {/* Desktop sidebar filter */}
        <aside className="hidden lg:block" aria-label="Filter doctors by speciality">
          <div className="rounded-2xl border border-border bg-card p-4">
            <h2 className="px-2 pb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Filter by speciality
            </h2>
            <div className="flex flex-col gap-1">
              {loading
                ? Array.from({ length: 8 }).map((_, i) => (
                    <Skeleton key={i} className="h-9 w-full rounded-lg" />
                  ))
                : filterButtons.map((s) => {
                    const active = activeFilter === s
                    const icon = s === ALL_FILTER ? null : SPECIALITY_ICON[s]
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setActiveFilter(s)}
                        aria-pressed={active}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        )}
                      >
                        {s === ALL_FILTER ? (
                          <LayoutGrid className="h-4 w-4 shrink-0" />
                        ) : icon ? (
                          <img
                            src={icon}
                            alt=""
                            aria-hidden="true"
                            className={cn("h-5 w-5 shrink-0", active && "brightness-0 invert")}
                          />
                        ) : (
                          <Stethoscope className="h-4 w-4 shrink-0" />
                        )}
                        {s === ALL_FILTER ? "All specialities" : s}
                      </button>
                    )
                  })}
            </div>
          </div>
        </aside>

        {/* Doctor grid / loading / empty state */}
        <div>
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="flex flex-col items-center rounded-2xl border border-border bg-card p-5"
                >
                  <Skeleton className="h-24 w-24 rounded-full" />
                  <Skeleton className="mt-4 h-4 w-32" />
                  <Skeleton className="mt-2 h-3 w-24" />
                  <Skeleton className="mt-4 h-6 w-20" />
                </div>
              ))}
            </div>
          ) : filteredDoctors.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center"
            >
              <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
                <Stethoscope className="h-7 w-7" />
              </span>
              <h3 className="text-lg font-semibold text-foreground">No doctors found</h3>
              <p className="max-w-sm text-sm text-muted-foreground">
                {q
                  ? `No doctor matches “${trimmedQuery}”${activeFilter !== ALL_FILTER ? ` in ${activeFilter}` : ""}. Try a shorter name or a different spelling.`
                  : activeFilter === ALL_FILTER
                    ? "There are no doctors in our directory yet. Please check back soon."
                    : `We don't currently have any ${activeFilter.toLowerCase()} specialists listed. Try another speciality.`}
              </p>
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                {q && (
                  <Button type="button" variant="outline" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                )}
                {!q && activeFilter !== ALL_FILTER && (
                  <Button type="button" variant="outline" onClick={() => setActiveFilter(ALL_FILTER)}>
                    View all specialities
                  </Button>
                )}
              </div>
            </motion.div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredDoctors.map((d, i) => (
                <DoctorCard key={d.id} doctor={d} index={i} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
