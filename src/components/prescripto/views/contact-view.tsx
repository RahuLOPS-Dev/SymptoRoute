"use client"

import { useState, type FormEvent } from "react"
import { motion } from "framer-motion"
import { MapPin, Phone, Mail, Sparkles, Send } from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

type InfoCard = {
  icon: React.ReactNode
  title: string
  lines: string
}

const INFO: InfoCard[] = [
  {
    icon: <MapPin className="h-6 w-6" />,
    title: "Our address",
    lines: "SymptoRoute Project Lab,\nDepartment of CSE,\nPrayagraj, Uttar Pradesh 211010",
  },
  {
    icon: <Phone className="h-6 w-6" />,
    title: "Contact us",
    lines: "+91 98765 43210\n+91 522 123 4567",
  },
  {
    icon: <Mail className="h-6 w-6" />,
    title: "Email us",
    lines: "support@symptoroute.dev\nteam@symptoroute.dev",
  },
]

type ContactForm = {
  name: string
  email: string
  subject: string
  message: string
}

const EMPTY_FORM: ContactForm = { name: "", email: "", subject: "", message: "" }

export function ContactView() {
  const go = useAppStore((s) => s.go)
  const [form, setForm] = useState<ContactForm>(EMPTY_FORM)

  function update<K extends keyof ContactForm>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      toast.error("Please fill in your name, email and message before sending.")
      return
    }
    toast.success("Thanks! We'll get back to you within a day.")
    setForm(EMPTY_FORM)
  }

  return (
    <div className="flex flex-col gap-12 pb-4">
      {/* Heading + subtitle */}
      <header className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="flex flex-col gap-3">
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
          >
            Contact <span className="text-primary">us</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05 }}
            className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            Questions, feedback or partnership ideas? The SymptoRoute team is one
            message away — we usually reply within a day.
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
              src="/illustrations/contact.png"
              alt="SymptoRoute contact illustration"
              className="relative h-72 w-72 rounded-3xl border border-border object-cover shadow-sm"
            />
          </div>
        </motion.div>
      </header>

      {/* Info cards */}
      <section className="grid gap-5 sm:grid-cols-3">
        {INFO.map((c, i) => (
          <motion.div
            key={c.title}
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.35, delay: i * 0.07 }}
            className="rounded-2xl border border-border bg-card p-6 shadow-sm"
          >
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-primary/10 text-primary">
              {c.icon}
            </span>
            <h2 className="mt-4 text-base font-semibold text-foreground">{c.title}</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {c.lines}
            </p>
          </motion.div>
        ))}
      </section>

      {/* Contact form */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.35 }}
        className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
      >
        <h2 className="text-xl font-semibold text-foreground sm:text-2xl">Send us a message</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Fill in the form below and we&apos;ll get back to you shortly.
        </p>
        <form onSubmit={handleSubmit} noValidate className="mt-6 grid max-w-2xl gap-5">
          <div className="grid gap-2">
            <Label htmlFor="contact-name">Name</Label>
            <Input
              id="contact-name"
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="contact-email">Email</Label>
            <Input
              id="contact-email"
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="contact-subject">Subject</Label>
            <Input
              id="contact-subject"
              value={form.subject}
              onChange={(e) => update("subject", e.target.value)}
              placeholder="What's this about?"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="contact-message">Message</Label>
            <Textarea
              id="contact-message"
              value={form.message}
              onChange={(e) => update("message", e.target.value)}
              placeholder="Write your message…"
              rows={5}
              required
            />
          </div>
          <div>
            <Button type="submit" className="gap-2">
              <Send className="h-4 w-4" /> Send message
            </Button>
          </div>
        </form>
      </motion.section>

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
            Feeling unwell right now?
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-violet-100 sm:text-base">
            Skip the search — describe what you feel and let our AI point you to
            the right doctor in seconds.
          </p>
          <Button
            size="lg"
            onClick={() => go("symptom-checker")}
            className="mt-2 gap-2 bg-white text-violet-700 hover:bg-violet-50"
          >
            <Sparkles className="h-4 w-4" /> Check my symptoms
          </Button>
        </div>
      </motion.section>
    </div>
  )
}
