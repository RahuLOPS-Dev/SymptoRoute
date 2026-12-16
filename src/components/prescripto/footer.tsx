"use client"

import { Mail, Phone, MapPin, Heart, Sparkles } from "lucide-react"
import { useAppStore } from "@/store/app-store"
import type { View } from "@/lib/types"

const COMPANY: { label: string; view: View }[] = [
  { label: "Home", view: "home" },
  { label: "All Doctors", view: "doctors" },
  { label: "About us", view: "about" },
  { label: "Contact", view: "contact" },
]

const FEATURES: { label: string; view: View }[] = [
  { label: "AI Symptom Checker", view: "symptom-checker" },
  { label: "Browse by speciality", view: "doctors" },
  { label: "My appointments", view: "my-appointments" },
]

const LEGAL: { label: string; href: string }[] = [
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Terms of Service", href: "/terms" },
  { label: "Refund & Cancellation Policy", href: "/refund-policy" },
]

export function Footer() {
  const go = useAppStore((s) => s.go)

  return (
    <footer className="mt-auto border-t border-border bg-muted/30">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand */}
          <div className="lg:col-span-2 lg:pr-8">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-sky-700 shadow-sm">
                <svg viewBox="0 0 48 48" className="h-5 w-5" fill="none" aria-hidden="true">
                  <path d="M9 30 C 15 30, 15 18, 21 18 C 27 18, 27 30, 33 30 L 37 30" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" fill="none"/>
                  <circle cx="37" cy="30" r="3.2" fill="#ffffff"/>
                </svg>
              </span>
              <span className="text-lg font-extrabold tracking-tight text-foreground">
                Sympto<span className="text-primary">Route</span>
              </span>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Your trusted companion for finding the right doctor — now with an
              AI symptom checker that listens to how you actually feel and
              routes you to the right speciality.
            </p>
            <div className="mt-5 flex flex-col gap-2 text-sm text-muted-foreground">
              <span className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" />
                SymptoRoute Project Lab, Naini, Prayagraj 211010, Uttar Pradesh
              </span>
              <span className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-primary" />
                +91 98765 43210
              </span>
              <span className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-primary" />
                support@symptoroute.dev
              </span>
            </div>
          </div>

          {/* Company */}
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-foreground">Company</p>
            <ul className="mt-4 space-y-3 text-sm">
              {COMPANY.map((c) => (
                <li key={c.view}>
                  <button
                    onClick={() => go(c.view)}
                    className="text-muted-foreground transition-colors hover:text-primary"
                  >
                    {c.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* AI features */}
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-foreground">AI Features</p>
            <ul className="mt-4 space-y-3 text-sm">
              {FEATURES.map((c) => (
                <li key={c.view}>
                  <button
                    onClick={() => go(c.view)}
                    className="flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary"
                  >
                    {c.view === "symptom-checker" && <Sparkles className="h-3.5 w-3.5 text-primary" />}
                    {c.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal — real crawlable links (static pages, required by payment
              processors such as Razorpay before merchant activation) */}
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-foreground">Legal</p>
            <ul className="mt-4 space-y-3 text-sm">
              {LEGAL.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className="text-muted-foreground transition-colors hover:text-primary"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-3 border-t border-border py-6 text-xs text-muted-foreground sm:flex-row">
          <p>© {new Date().getFullYear()} SymptoRoute. All rights reserved.</p>
          <p className="flex items-center gap-1.5">
            Made with <Heart className="h-3.5 w-3.5 fill-primary text-primary" /> for better healthcare access
          </p>
        </div>
      </div>
    </footer>
  )
}
