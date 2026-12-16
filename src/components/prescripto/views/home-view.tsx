"use client"

import { useMemo } from "react"
import { motion } from "framer-motion"
import {
  Stethoscope, Sparkles, ArrowRight, CalendarCheck, ShieldCheck,
  BrainCircuit, Activity, Search, HeartPulse, Clock,
} from "lucide-react"
import { useAppStore } from "@/store/app-store"
import { useDoctors } from "@/hooks/use-doctors"
import { DoctorCard } from "@/components/prescripto/doctor-card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const HOW_STEPS = [
  {
    icon: <Search className="h-5 w-5" />,
    title: "Describe or browse",
    text: "Type how you feel in plain words, or pick a speciality directly. No rigid dropdowns.",
  },
  {
    icon: <BrainCircuit className="h-5 w-5" />,
    title: "AI routes you",
    text: "Our hybrid AI extracts symptoms and recommends the right speciality — with a safe fallback when unsure.",
  },
  {
    icon: <CalendarCheck className="h-5 w-5" />,
    title: "Book a slot",
    text: "Pick a date and time that works. Booked slots disappear in real time so you never double-book.",
  },
]

export function HomeView() {
  const { go, openSpeciality, openDoctor } = useAppStore()
  const { doctors, loading } = useDoctors()

  const specialities = useMemo(() => {
    const set = new Set<string>()
    doctors.forEach((d) => set.add(d.speciality))
    return Array.from(set)
  }, [doctors])

  const topDoctors = useMemo(() => doctors.slice(0, 8), [doctors])

  return (
    <div className="flex flex-col gap-24 pb-8">
      {/* ── Hero ────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-primary/15 via-primary/5 to-transparent px-6 py-16 min-h-[85vh] flex items-center sm:px-12 lg:px-16">
        <div className="bg-grid-pattern absolute inset-0 opacity-50" />
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-primary/20 blur-3xl" />
        <div className="absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
        {/* Synced aurora blobs — same cyan/blue/violet palette as the text-wave */}
        <div className="aurora-blob aurora-blob-1 h-[30rem] w-[30rem] -left-24 -top-12" />
        <div className="aurora-blob aurora-blob-2 h-[26rem] w-[26rem] -right-8 bottom-0" />
        <div className="aurora-blob aurora-blob-3 h-[22rem] w-[22rem] left-1/3 top-1/3" />

        <div className="relative grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1.5 text-xs font-medium text-primary"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Trusted care, powered by AI
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.05 }}
              className="mt-5 text-3xl font-bold leading-[1.1] tracking-tight text-foreground sm:text-4xl lg:text-5xl"
            >
              Book an appointment with the{" "}
              <span className="text-wave">
                right doctor
              </span>{" "}
              — in under a minute.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.1 }}
              className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
            >
              Not sure which speciality you need? Just describe your symptoms and
              SymptoRoute&apos;s AI symptom checker will route you to the right one —
              and get a recommendation you can trust.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.15 }}
              className="mt-8 flex flex-wrap gap-3"
            >
              <Button size="lg" onClick={() => go("doctors")} className="gap-2">
                <CalendarCheck className="h-4 w-4" /> Book appointment
              </Button>
              <Button size="lg" variant="outline" onClick={() => go("symptom-checker")} className="gap-2">
                <Sparkles className="h-4 w-4 text-primary" /> Try the AI symptom checker
              </Button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.25 }}
              className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground"
            >
              <span className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" /> Verified doctors</span>
              <span className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-primary" /> Real-time slots</span>
              <span className="flex items-center gap-1.5"><HeartPulse className="h-4 w-4 text-primary" /> Privacy first</span>
            </motion.div>
          </div>

          {/* Hero visual */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="relative hidden justify-center lg:flex"
          >
            <div className="relative">
              <div className="absolute -inset-4 rounded-3xl bg-primary/15 blur-2xl" />
              <img
                src="/illustrations/header.png"
                alt="SymptoRoute — a patient being routed to the right specialist"
                className="relative h-80 w-80 rounded-3xl border border-border object-cover shadow-md"
              />
              {/* floating chips */}
              <motion.div
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                className="absolute -right-3 top-8 flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium shadow-md"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Available now
              </motion.div>
              <motion.div
                animate={{ y: [0, 8, 0] }}
                transition={{ duration: 5, repeat: Infinity, ease: "easeInOut", delay: 0.5 }}
                className="absolute -left-4 bottom-10 flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium shadow-md"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" /> AI routed
              </motion.div>
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut", delay: 0.2 }}
                className="absolute right-4 -bottom-3 flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium shadow-md"
              >
                <CalendarCheck className="h-3.5 w-3.5 text-primary" /> {doctors.length} doctors
              </motion.div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Stats bar ──────────────────────────────────────────────── */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { value: `${doctors.length || "—"}`, label: "Verified doctors", icon: <Stethoscope className="h-5 w-5" /> },
          { value: `${specialities.length || "—"}`, label: "Specialities", icon: <Activity className="h-5 w-5" /> },
          { value: "100%", label: "AI-routed care", icon: <BrainCircuit className="h-5 w-5" /> },
          { value: "<1 min", label: "To book", icon: <Clock className="h-5 w-5" /> },
        ].map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.35, delay: i * 0.05 }}
            className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">{s.icon}</span>
            <div>
              <p className="text-xl font-bold text-foreground">{s.value}</p>
              <p className="text-xs text-muted-foreground">{s.label}</p>
            </div>
          </motion.div>
        ))}
      </section>

      {/* ── Browse by speciality ────────────────────────────────────── */}
      <section>
        <div className="text-center">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Find by speciality</h2>
          <p className="mt-2 text-sm text-muted-foreground">Browse our trusted doctors across every speciality.</p>
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          {loading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-9 w-28 rounded-full" />)
            : specialities.map((s, i) => (
                <motion.button
                  key={s}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.3, delay: Math.min(i * 0.03, 0.3) }}
                  whileHover={{ y: -2 }}
                  onClick={() => openSpeciality(s)}
                  className={cn(
                    "rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-sm",
                    "transition-colors hover:border-primary/40 hover:text-primary"
                  )}
                >
                  {s}
                </motion.button>
              ))}
        </div>
      </section>

      {/* ── Top doctors ────────────────────────────────────────────── */}
      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Top doctors to book</h2>
            <p className="mt-1 text-sm text-muted-foreground">Hand-picked specialists available this week.</p>
          </div>
          <Button variant="ghost" onClick={() => go("doctors")} className="gap-1 text-primary hover:text-primary">
            View all <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {loading
            ? Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="rounded-2xl border border-border bg-card p-5">
                  <Skeleton className="mx-auto h-24 w-24 rounded-full" />
                  <Skeleton className="mx-auto mt-4 h-4 w-32" />
                  <Skeleton className="mx-auto mt-2 h-3 w-24" />
                  <Skeleton className="mx-auto mt-4 h-6 w-20" />
                </div>
              ))
            : topDoctors.map((d, i) => <DoctorCard key={d.id} doctor={d} index={i} />)}
        </div>
      </section>

      {/* ── AI callout (violet accent to mark the AI feature) ────────── */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-teal-700 via-teal-800 to-slate-900 px-6 py-10 text-white sm:px-12 sm:py-14">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-16 left-10 h-56 w-56 rounded-full bg-teal-400/20 blur-3xl" />
        <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" /> AI Symptom Checker
            </span>
            <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
              Not sure which doctor you need? Let the AI figure it out.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-violet-100 sm:text-base">
              Describe your symptoms in your own words. Our AI extracts them,
              predicts a likely condition, scores severity and routes you to the
              right speciality — with a safe fallback to a General Physician
              when it isn&apos;t sure.
            </p>
          </div>
          <Button
            size="lg"
            onClick={() => go("symptom-checker")}
            className="shrink-0 gap-2 bg-white text-violet-700 hover:bg-violet-50"
          >
            <BrainCircuit className="h-5 w-5" /> Open the checker
          </Button>
        </div>
      </section>

      {/* ── How it works ────────────────────────────────────────────── */}
      <section>
        <div className="text-center">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">How SymptoRoute works</h2>
          <p className="mt-2 text-sm text-muted-foreground">Three simple steps from feeling unwell to booked.</p>
        </div>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {HOW_STEPS.map((step, i) => (
            <motion.div
              key={step.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: i * 0.08 }}
              className="relative rounded-2xl border border-border bg-card p-6"
            >
              <span className="absolute right-5 top-5 text-4xl font-bold text-primary/10">{i + 1}</span>
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">{step.icon}</span>
              <h3 className="mt-4 text-lg font-semibold text-foreground">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ── CTA strip ───────────────────────────────────────────────── */}
      <section className="rounded-3xl border border-border bg-card p-8 text-center sm:p-12">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Ready to feel better?
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
          Book an appointment with a verified specialist, or let our AI point
          you to the right one.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button size="lg" onClick={() => go("doctors")} className="gap-2">
            <Stethoscope className="h-4 w-4" /> Browse all doctors
          </Button>
          <Button size="lg" variant="outline" onClick={() => go("symptom-checker")} className="gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Check my symptoms
          </Button>
        </div>
      </section>
    </div>
  )
}
