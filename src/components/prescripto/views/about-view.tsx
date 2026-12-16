"use client"

import { motion } from "framer-motion"
import { BrainCircuit, BadgeCheck, CalendarCheck, ShieldCheck, Sparkles } from "lucide-react"
import { useAppStore } from "@/store/app-store"
import { Button } from "@/components/ui/button"

type Feature = {
  icon: React.ReactNode
  title: string
  text: string
}

const FEATURES: Feature[] = [
  {
    icon: <BrainCircuit className="h-6 w-6" />,
    title: "AI-assisted routing",
    text: "Describe your symptoms in plain language and our AI pipeline suggests the right speciality — with a safe fallback to a General Physician when unsure.",
  },
  {
    icon: <BadgeCheck className="h-6 w-6" />,
    title: "Trusted, verified doctors",
    text: "Every doctor on SymptoRoute is added by our admin team with verified degrees and experience.",
  },
  {
    icon: <CalendarCheck className="h-6 w-6" />,
    title: "Effortless booking",
    text: "Pick a date and time slot that works for you — booked slots disappear in real time.",
  },
  {
    icon: <ShieldCheck className="h-6 w-6" />,
    title: "Privacy first",
    text: "Your account and appointments stay private to you; only the doctor you book can see them.",
  },
]

export function AboutView() {
  const go = useAppStore((s) => s.go)

  return (
    <div className="flex flex-col gap-12 pb-4">
      {/* Heading + intro */}
      <header className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="flex flex-col gap-4">
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
          >
            About <span className="text-primary">SymptoRoute</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05 }}
            className="max-w-3xl text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            SymptoRoute is an intelligent doctor-appointment system. Describe your
            symptoms in plain language and our AI pipeline — symptom extraction,
            disease prediction and severity scoring — routes you to the right
            doctor, with the booking urgency tailored to how severe your case
            looks.
          </motion.p>
        </div>
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.1 }}
          className="hidden justify-center lg:flex"
        >
          <div className="relative">
            <div className="absolute -inset-3 rounded-3xl bg-primary/15 blur-2xl" />
            <img
              src="/illustrations/about.png"
              alt="SymptoRoute illustration — routing a patient to the right doctor"
              className="relative h-72 w-72 rounded-3xl border border-border object-cover shadow-sm"
            />
          </div>
        </motion.div>
      </header>

      {/* Why choose SymptoRoute */}
      <section className="flex flex-col gap-6">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Why choose SymptoRoute
        </h2>
        <div className="grid gap-5 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: i * 0.07 }}
              className="rounded-2xl border border-border bg-card p-6 shadow-sm"
            >
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-primary/10 text-primary">
                {f.icon}
              </span>
              <h3 className="mt-4 text-lg font-semibold text-foreground">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Violet AI CTA */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.4 }}
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-teal-700 to-slate-900 p-8 text-center text-white sm:p-10"
      >
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-12 -left-12 h-56 w-56 rounded-full bg-teal-400/20 blur-3xl" />
        <div className="relative flex flex-col items-center gap-4">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" /> AI Symptom Checker
          </span>
          <h2 className="max-w-2xl text-2xl font-bold tracking-tight sm:text-3xl">
            Not sure which doctor you need?
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-violet-100 sm:text-base">
            Let the AI symptom checker figure it out for you.
          </p>
          <Button
            size="lg"
            onClick={() => go("symptom-checker")}
            className="mt-2 gap-2 bg-white text-violet-700 hover:bg-violet-50"
          >
            <Sparkles className="h-4 w-4" /> Open the AI Symptom Checker
          </Button>
        </div>
      </motion.section>
    </div>
  )
}
