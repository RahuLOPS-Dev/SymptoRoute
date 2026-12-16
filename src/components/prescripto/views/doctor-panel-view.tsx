"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { AnimatePresence, motion } from "framer-motion"
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  IndianRupee,
  Loader2,
  Lock,
  LogOut,
  Mail,
  NotebookPen,
  PauseOctagon,
  RefreshCw,
  Wand2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import type { PublicDoctor, Appointment } from "@/lib/types"
import { parseWorkingHours, hoursLabel } from "@/lib/availability"
import { CorrectionsReviewTab } from "@/components/prescripto/views/corrections-review"
import {
  BrandMark,
  CountUp,
  EcgLine,
  IconInput,
  ShineButton,
  usePrefersReducedMotion,
} from "@/components/prescripto/auth-shared"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

const TOKEN_KEY = "doctorToken"
const ALL_DAYS = [
  { n: 0, label: "Sun" },
  { n: 1, label: "Mon" },
  { n: 2, label: "Tue" },
  { n: 3, label: "Wed" },
  { n: 4, label: "Thu" },
  { n: 5, label: "Fri" },
  { n: 6, label: "Sat" },
]

const STATUS_TONE_CLASS: Record<string, string> = {
  open: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  closed: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  off: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  paused: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  offline: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  unapproved: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
}

/** slotDate format is DD_MM_YYYY (see lib/availability.ts). */
function todaySlotDate(): string {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, "0")}_${String(d.getMonth() + 1).padStart(2, "0")}_${d.getFullYear()}`
}

async function doctorFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = typeof window !== "undefined" ? sessionStorage.getItem(TOKEN_KEY) : null
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { token } : {}),
      ...(init?.headers as Record<string, string>),
    },
  })
  const data = await res.json().catch(() => ({ success: false, message: "Invalid server response." }))
  if (!res.ok || data.success === false) {
    throw new Error(data.message || `Request failed (${res.status})`)
  }
  return data as T
}

// ───────────────────────────────────────────────────────────────────────
// Doctor login — center-stage layout (v59), matching the patient login
// (v58): the auth card sits dead-center of a single page surface, the
// brand info spreads across the page beside it and the footer, and
// nothing overlaps anything. All auth logic unchanged.
// ───────────────────────────────────────────────────────────────────────

const DOCTOR_FEATURES = [
  {
    icon: CalendarCheck,
    title: "Appointments at a glance",
    text: "See every booking, mark visits completed, cancel when plans change.",
  },
  {
    icon: Clock,
    title: "Hours you control",
    text: "Set your working days and times. Pause instantly in an emergency.",
  },
  {
    icon: NotebookPen,
    title: "Shape the AI",
    text: "Review and correct the symptom router so routing keeps improving.",
  },
] as const

/** Subtle one-time rise-in for the info blocks (skipped on reduced motion). */
function fadeUp(reduced: boolean, delay: number): Record<string, unknown> {
  return reduced
    ? {}
    : {
        initial: { opacity: 0, y: 12 },
        animate: { opacity: 1, y: 0 },
        transition: { delay, duration: 0.45, ease: "easeOut" as const },
      }
}

/** Demo doctor for the 1-click autofill (v78). Any seeded doctor email works
 *  with this shared password — this is the one the login screen advertises. */
const DEMO_DOCTOR = {
  email: "richard.james@symptoroute.dev",
  password: "symptoroute-demo",
} as const

function DoctorLoginCard({ onLoggedIn }: { onLoggedIn: (token: string) => void }) {
  const go = useAppStore((s) => s.go)
  const reduced = usePrefersReducedMotion()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    if (!email || !password) {
      setError("Email and password are required.")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/doctor-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success)
        throw new Error(data?.message || "Login failed.")
      onLoggedIn(data.token)
      toast.success(data.message || `Welcome back!`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="flex min-h-screen flex-col bg-background"
    >
      {/* ── top bar: brand left, actions right ─────────────────────────── */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-5 pt-4 sm:px-8 sm:pt-5">
        <BrandMark />
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => go("home")}
            aria-label="Back to home"
            className="gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Back to home</span>
          </Button>
          <ThemeToggle />
        </div>
      </header>

      {/* ── main: the auth card dead-center; the brand info spreads out
            beside it (xl+) and across the footer — nothing overlaps ──── */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-5 sm:px-6">
        {/* compact headline — md up to xl */}
        <motion.div
          {...fadeUp(reduced, 0.15)}
          className="mb-6 hidden max-w-md text-center md:block xl:hidden"
        >
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Your practice, <span className="text-primary">in your control</span>.
          </h1>
        </motion.div>

        <div className="grid w-full max-w-6xl items-center gap-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)_minmax(0,1fr)]">
          {/* left — headline + intro (xl+) */}
          <motion.div {...fadeUp(reduced, 0.2)} className="hidden xl:block">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-foreground">
              Your practice, <span className="text-primary">in your control</span>.
            </h1>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground xl:text-base">
              The doctor panel keeps your bookings, working hours and the AI
              symptom-router feedback in one calm place.
            </p>
          </motion.div>

          {/* center — the auth card */}
          <div className="mx-auto w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-7">
            <div className="text-center">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">
                Welcome back, Doctor
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in to manage your appointments, hours and AI corrections.
              </p>
            </div>

            <form onSubmit={submit} noValidate className="mt-6 grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="doc-email">Email</Label>
                <IconInput
                  id="doc-email"
                  type="email"
                  icon={<Mail className="h-4 w-4" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@symptoroute.dev"
                  autoComplete="email"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="doc-password">Password</Label>
                <IconInput
                  id="doc-password"
                  type={showPw ? "text" : "password"}
                  icon={<Lock className="h-4 w-4" />}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                  autoComplete="current-password"
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? "Hide password" : "Show password"}
                      className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  }
                />
              </div>

              <AnimatePresence mode="wait">
                {error && (
                  <motion.p
                    key={error}
                    initial={{ opacity: 0, x: 0 }}
                    animate={{ opacity: 1, x: [0, -8, 8, -5, 5, 0] }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.4 }}
                    className="flex items-center gap-2 rounded-lg bg-rose-500/10 px-3 py-2.5 text-sm text-rose-600 dark:text-rose-400"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {error}
                  </motion.p>
                )}
              </AnimatePresence>

              <ShineButton type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
              </ShineButton>

              {/* v78: 1-click demo autofill (the credentials were already
                  shown as plain text — now they are also one tap away). */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEmail(DEMO_DOCTOR.email)
                    setPassword(DEMO_DOCTOR.password)
                    setError(null)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-primary/40 bg-primary/5 px-3.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  aria-label="Autofill demo doctor credentials"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Autofill demo doctor
                </button>
                <p className="text-center text-xs text-muted-foreground">
                  Demo doctor:{" "}
                  <span className="whitespace-nowrap">{DEMO_DOCTOR.email}</span>{" "}
                  <span className="whitespace-nowrap">/ {DEMO_DOCTOR.password}</span>
                </p>
              </div>
            </form>

            {/* v78: doctor "Forgot password" helper — doctors cannot
                self-reset (no email-verified recovery flow for doctor
                accounts by design); the admin can reset it from the panel. */}
            <p className="mt-5 border-t border-border pt-4 text-center text-xs leading-relaxed text-muted-foreground">
              Doctor accounts are created and approved by the SymptoRoute admin.
              <br />
              Forgot your password? Email{" "}
              <a
                href="mailto:support@symptoroute.dev?subject=Doctor%20password%20reset"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                support@symptoroute.dev
              </a>{" "}
              and the admin will reset it for you.
            </p>
          </div>

          {/* right — feature list (xl+) */}
          <motion.ul {...fadeUp(reduced, 0.3)} className="hidden gap-8 xl:grid">
            {DOCTOR_FEATURES.map((f) => (
              <li key={f.title} className="flex items-start gap-3.5">
                <f.icon
                  className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-foreground">{f.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {f.text}
                  </p>
                </div>
              </li>
            ))}
          </motion.ul>
        </div>
      </main>

      {/* ── footer: ECG trace + stats, spread across the page width ────── */}
      <motion.footer {...fadeUp(reduced, 0.35)} className="relative z-10 mt-auto">
        <EcgLine reduced={reduced} />
        <div className="mx-auto flex w-full max-w-5xl items-start justify-between gap-6 px-6 pb-5 sm:pb-6">
          <div className="text-center">
            <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              82+
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Doctors</p>
          </div>
          <div className="text-center">
            <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              20
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Specialities</p>
          </div>
          <div className="text-center">
            <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              24/7
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Booking window</p>
          </div>
        </div>
      </motion.footer>
    </motion.div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Loading skeleton for the panel's first fetch
// ───────────────────────────────────────────────────────────────────────
function PanelSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-border/60 bg-background/90 px-4 py-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl items-center gap-3">
          <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
          <div className="space-y-1.5">
            <div className="h-4 w-40 animate-pulse rounded bg-muted" />
            <div className="h-3 w-56 animate-pulse rounded bg-muted" />
          </div>
        </div>
      </div>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-border bg-card"
              style={{ animationDelay: `${i * 120}ms` }}
            />
          ))}
        </div>
        <div className="mt-6 h-10 w-72 animate-pulse rounded-lg bg-muted" />
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-lg border border-border bg-card"
              style={{ animationDelay: `${i * 120}ms` }}
            />
          ))}
        </div>
      </main>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// KPI stat card
// ───────────────────────────────────────────────────────────────────────
function StatCard({
  icon: Icon,
  label,
  value,
  prefix = "",
  suffix = "",
  tone,
  index,
}: {
  icon: typeof CalendarCheck
  label: string
  value: number
  prefix?: string
  suffix?: string
  tone: "cyan" | "emerald" | "violet" | "amber"
  index: number
}) {
  const tones = {
    cyan: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.4 }}
      whileHover={{ y: -3 }}
      className="rounded-xl border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
            tones[tone]
          )}
        >
          <Icon className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          <p className="text-xl font-bold tracking-tight text-foreground">
            {prefix}
            <CountUp to={value} />
            {suffix}
          </p>
        </div>
      </div>
    </motion.div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Appointments tab — filter pills + animated rows
// ───────────────────────────────────────────────────────────────────────
type ApptFilter = "all" | "upcoming" | "completed" | "cancelled"

const FILTERS: { id: ApptFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
]

function DoctorAppointmentsTab({
  appointments,
  onChanged,
}: {
  appointments: Appointment[]
  onChanged: () => void
}) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [filter, setFilter] = useState<ApptFilter>("all")

  const counts = useMemo(
    () => ({
      all: appointments.length,
      upcoming: appointments.filter((a) => !a.cancelled && !a.isCompleted).length,
      completed: appointments.filter((a) => a.isCompleted).length,
      cancelled: appointments.filter((a) => a.cancelled).length,
    }),
    [appointments]
  )

  const filtered = useMemo(() => {
    switch (filter) {
      case "upcoming":
        return appointments.filter((a) => !a.cancelled && !a.isCompleted)
      case "completed":
        return appointments.filter((a) => a.isCompleted)
      case "cancelled":
        return appointments.filter((a) => a.cancelled)
      default:
        return appointments
    }
  }, [appointments, filter])

  async function act(id: string, action: "complete" | "cancel") {
    setBusyId(id)
    try {
      await doctorFetch(`/api/doctor/appointments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      })
      toast.success(action === "complete" ? "Marked completed." : "Cancelled.")
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed.")
    } finally {
      setBusyId(null)
    }
  }

  const today = todaySlotDate()

  return (
    <div className="grid gap-4">
      {/* filter pills with sliding indicator */}
      <div
        role="tablist"
        aria-label="Filter appointments"
        className="flex flex-wrap gap-1 rounded-xl bg-muted p-1 sm:inline-flex sm:self-start"
      >
        {FILTERS.map((f) => {
          const active = filter === f.id
          const count = counts[f.id]
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setFilter(f.id)}
              className="relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {active && (
                <motion.span
                  layoutId="appt-filter-pill"
                  className="absolute inset-0 rounded-lg border border-border/50 bg-card shadow-sm"
                  transition={{ type: "spring", stiffness: 400, damping: 34 }}
                />
              )}
              <span
                className={cn(
                  "relative z-10 transition-colors duration-200",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
                <span
                  className={cn(
                    "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                    active ? "bg-primary/15 text-primary" : "bg-foreground/10 text-muted-foreground"
                  )}
                >
                  {count}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="prescripto-scroll max-h-[32rem] overflow-y-auto rounded-xl border border-border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Patient</TableHead>
              <TableHead>Slot</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-12">
                  <div className="flex flex-col items-center gap-2 text-center">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
                      <CalendarDays className="h-6 w-6" />
                    </span>
                    <p className="text-sm font-medium text-foreground">
                      {appointments.length === 0
                        ? "No appointments booked yet"
                        : `No ${filter} appointments`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {appointments.length === 0
                        ? "When a patient books a slot with you, it appears here."
                        : "Try a different filter to see more."}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              <AnimatePresence mode="popLayout">
                {filtered.map((a, i) => {
                  const isToday = a.slotDate === today
                  return (
                    <motion.tr
                      key={a.id}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -24 }}
                      transition={{ delay: i * 0.03, duration: 0.25 }}
                      className="border-b border-border/60 transition-colors hover:bg-muted/40"
                    >
                      <TableCell>
                        <p className="font-medium text-foreground">{a.userName}</p>
                        <p className="text-xs text-muted-foreground">{a.userEmail}</p>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5">
                          {a.slotDate.replaceAll("_", "/")} · {a.slotTime}
                          {isToday && !a.cancelled && !a.isCompleted && (
                            <Badge className="border-0 bg-primary/15 text-primary">Today</Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>₹{a.amount}</TableCell>
                      <TableCell>
                        {a.cancelled ? (
                          <Badge variant="outline" className="text-rose-600 dark:text-rose-400">Cancelled</Badge>
                        ) : a.isCompleted ? (
                          <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400">Completed</Badge>
                        ) : (
                          <Badge variant="outline" className="text-primary">Upcoming</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === a.id || a.isCompleted || a.cancelled}
                            onClick={() => act(a.id, "complete")}
                            className="gap-1.5"
                          >
                            {busyId === a.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                            Complete
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busyId === a.id || a.cancelled || a.isCompleted}
                            onClick={() => act(a.id, "cancel")}
                            aria-label="Cancel appointment"
                            className="text-rose-600 hover:bg-rose-500/10"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </motion.tr>
                  )
                })}
              </AnimatePresence>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Profile & Hours tab
// ───────────────────────────────────────────────────────────────────────
function ProfileTab({
  doctor,
  onChanged,
}: {
  doctor: PublicDoctor
  onChanged: () => void
}) {
  const wh = useMemo(() => parseWorkingHours(doctor.workingHours), [doctor.workingHours])
  const [about, setAbout] = useState(doctor.about)
  const [fees, setFees] = useState(String(doctor.fees))
  const [address1, setAddress1] = useState(doctor.address1)
  const [address2, setAddress2] = useState(doctor.address2)
  const [start, setStart] = useState(wh.start)
  const [end, setEnd] = useState(wh.end)
  const [days, setDays] = useState<number[]>(wh.days)
  const [saving, setSaving] = useState(false)

  // sync local state when the doctor prop changes (after refresh).
  useEffect(() => {
    setAbout(doctor.about)
    setFees(String(doctor.fees))
    setAddress1(doctor.address1)
    setAddress2(doctor.address2)
    const w = parseWorkingHours(doctor.workingHours)
    setStart(w.start)
    setEnd(w.end)
    setDays(w.days)
  }, [doctor])

  function toggleDay(n: number) {
    setDays((prev) => (prev.includes(n) ? prev.filter((d) => d !== n) : [...prev, n]))
  }

  async function save() {
    setSaving(true)
    try {
      await doctorFetch("/api/doctor/profile", {
        method: "POST",
        body: JSON.stringify({
          about,
          fees: Number(fees) || 0,
          address1,
          address2,
          workingHours: { start, end, days },
        }),
      })
      toast.success("Profile updated.")
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="rounded-xl border border-border bg-card p-5 shadow-sm"
      >
        <h3 className="text-sm font-semibold text-foreground">Profile details</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Name, speciality and approval are admin-controlled.
        </p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label>About</Label>
            <Textarea rows={4} value={about} onChange={(e) => setAbout(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Consultation fee (₹)</Label>
              <Input type="number" min={0} value={fees} onChange={(e) => setFees(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label>Status</Label>
              <Input value={`${doctor.approved ? "Approved" : "Pending"}${doctor.paused ? " · Paused" : ""}`} disabled />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Address line 1</Label>
            <Input value={address1} onChange={(e) => setAddress1(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Address line 2</Label>
            <Input value={address2} onChange={(e) => setAddress2(e.target.value)} />
          </div>
          <Button onClick={save} disabled={saving} className="mt-2 gap-2">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save profile
          </Button>
        </div>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.08 }}
        className="rounded-xl border border-border bg-card p-5 shadow-sm"
      >
        <h3 className="text-sm font-semibold text-foreground">Working hours</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {hoursLabel(doctor.workingHours)}
        </p>
        <div className="mt-4 grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Start</Label>
              <Select value={start} onValueChange={setStart}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["09:00", "10:00", "11:00", "12:00"].map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>End</Label>
              <Select value={end} onValueChange={setEnd}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["17:00", "18:00", "19:00", "20:00"].map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Working days</Label>
            <div className="flex flex-wrap gap-2">
              {ALL_DAYS.map((d) => {
                const active = days.includes(d.n)
                return (
                  <motion.button
                    key={d.n}
                    type="button"
                    onClick={() => toggleDay(d.n)}
                    aria-pressed={active}
                    whileTap={{ scale: 0.92 }}
                    className={cn(
                      "rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-card text-foreground hover:border-primary/40"
                    )}
                  >
                    {d.label}
                  </motion.button>
                )
              })}
            </div>
          </div>
          <Button onClick={save} disabled={saving} className="mt-2 gap-2">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save hours
          </Button>
        </div>
      </motion.section>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Main doctor panel view
// ───────────────────────────────────────────────────────────────────────
export function DoctorPanelView() {
  const go = useAppStore((s) => s.go)
  const [token, setToken] = useState<string | null>(null)
  const [tab, setTab] = useState<"appointments" | "profile" | "corrections">("appointments")
  const [doctor, setDoctor] = useState<PublicDoctor | null>(null)
  const [statusLabel, setStatusLabel] = useState("")
  const [statusTone, setStatusTone] = useState("offline")
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(false)
  const [togglingPause, setTogglingPause] = useState(false)

  useEffect(() => {
    const t = sessionStorage.getItem(TOKEN_KEY)
    if (t) setToken(t)
  }, [])

  const refresh = useCallback(
    async (silent = false) => {
      if (!token) return
      if (!silent) setLoading(true)
      try {
        const [me, appts] = await Promise.all([
          doctorFetch<{ doctor: PublicDoctor; statusLabel: string; statusTone: string }>("/api/doctor/me"),
          doctorFetch<{ appointments: Appointment[] }>("/api/doctor/appointments"),
        ])
        setDoctor(me.doctor)
        setStatusLabel(me.statusLabel)
        setStatusTone(me.statusTone)
        setAppointments(appts.appointments)
      } catch (e) {
        if (!silent) {
          toast.error(e instanceof Error ? e.message : "Failed to load doctor panel.")
          setToken(null)
          sessionStorage.removeItem(TOKEN_KEY)
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [token]
  )

  useEffect(() => {
    if (token) void refresh()
  }, [token, refresh])

  // Live feel: silently re-sync every 45s while the tab is visible.
  useEffect(() => {
    if (!token) return
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refresh(true)
      }
    }, 45_000)
    return () => clearInterval(id)
  }, [token, refresh])

  async function togglePause() {
    if (!doctor) return
    setTogglingPause(true)
    const next = !doctor.paused
    try {
      await doctorFetch("/api/doctor/profile", {
        method: "POST",
        body: JSON.stringify({ paused: next }),
      })
      toast.success(next ? "Paused. Patients cannot book new slots with you." : "Pause lifted. Accepting bookings again.")
      await refresh(true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Toggle failed.")
    } finally {
      setTogglingPause(false)
    }
  }

  function logout() {
    sessionStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setDoctor(null)
    go("home")
  }

  // KPI stats — computed BEFORE the early returns so hook order is stable.
  const stats = useMemo(() => {
    const active = appointments.filter((a) => !a.cancelled)
    return {
      upcoming: active.filter((a) => !a.isCompleted).length,
      completed: appointments.filter((a) => a.isCompleted && !a.cancelled).length,
      today: active.filter((a) => a.slotDate === todaySlotDate()).length,
      earned: appointments
        .filter((a) => a.isCompleted && !a.cancelled)
        .reduce((sum, a) => sum + a.amount, 0),
    }
  }, [appointments])

  if (!token) {
    return <DoctorLoginCard onLoggedIn={(t) => {
      sessionStorage.setItem(TOKEN_KEY, t)
      setToken(t)
    }} />
  }

  // First fetch after login: show a shaped skeleton, not the login card.
  if (!doctor) return <PanelSkeleton />

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <img
              src={doctor.image}
              alt={`Portrait of ${doctor.name}`}
              className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
            />
            <div>
              <h1 className="text-base font-bold tracking-tight text-foreground sm:text-lg">{doctor.name}</h1>
              <p className="text-xs text-muted-foreground">{doctor.speciality} · {doctor.degree}</p>
            </div>
            <Badge className={cn("ml-1 gap-1.5 border-0", STATUS_TONE_CLASS[statusTone] || "bg-muted text-muted-foreground")}>
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  statusTone === "open" && "animate-pulse bg-emerald-500",
                  statusTone === "paused" && "bg-orange-500",
                  statusTone === "unapproved" && "bg-rose-500",
                  !["open", "paused", "unapproved"].includes(statusTone) && "bg-zinc-400"
                )}
              />
              {statusLabel}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={togglePause}
              disabled={togglingPause || loading}
              className={cn(
                "gap-2 border-orange-300 text-orange-600 hover:bg-orange-50 hover:text-orange-700 dark:border-orange-500/30 dark:text-orange-400 dark:hover:bg-orange-500/10",
                doctor.paused && "bg-orange-500 text-white hover:bg-orange-600 dark:bg-orange-500 dark:text-white"
              )}
            >
              {togglingPause ? <Loader2 className="h-4 w-4 animate-spin" /> : <PauseOctagon className="h-4 w-4" />}
              {doctor.paused ? "Resume bookings" : "Emergency pause"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void refresh(false)} disabled={loading} className="gap-2">
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => go("home")} className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Back to site
            </Button>
            <Button variant="ghost" size="sm" onClick={logout} className="gap-2 text-destructive">
              <LogOut className="h-4 w-4" /> Logout
            </Button>
          </div>
        </div>
      </header>

      {/* Status banners */}
      <AnimatePresence>
        {doctor.paused && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden bg-orange-500/10 border-b border-orange-500/20"
          >
            <p className="px-4 py-2 text-center text-sm font-medium text-orange-700 dark:text-orange-300">
              <AlertTriangle className="mr-1.5 inline h-4 w-4 align-text-bottom" />
              You are paused. Patients cannot book new slots with you right now.
            </p>
          </motion.div>
        )}
        {!doctor.approved && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden bg-rose-500/10 border-b border-rose-500/20"
          >
            <p className="px-4 py-2 text-center text-sm font-medium text-rose-700 dark:text-rose-300">
              Your account is pending admin approval. Patients cannot see your profile yet.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* KPI cards */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard icon={Clock} label="Upcoming appointments" value={stats.upcoming} tone="cyan" index={0} />
          <StatCard icon={CheckCircle2} label="Completed visits" value={stats.completed} tone="emerald" index={1} />
          <StatCard icon={CalendarCheck} label="Today's bookings" value={stats.today} tone="violet" index={2} />
          <StatCard icon={IndianRupee} label="Earned (completed)" value={stats.earned} tone="amber" index={3} />
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="mt-6">
          <TabsList>
            <TabsTrigger value="appointments" className="gap-1.5">
              <CalendarDays className="h-4 w-4" />
              Appointments
              {stats.upcoming > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {stats.upcoming}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="profile" className="gap-1.5">
              <Activity className="h-4 w-4" />
              Profile &amp; Hours
            </TabsTrigger>
            <TabsTrigger value="corrections" className="gap-1.5">
              <NotebookPen className="h-4 w-4" />
              Corrections
            </TabsTrigger>
          </TabsList>

          <TabsContent value="appointments" className="mt-6">
            <DoctorAppointmentsTab appointments={appointments} onChanged={() => void refresh(true)} />
          </TabsContent>
          <TabsContent value="profile" className="mt-6">
            <ProfileTab doctor={doctor} onChanged={() => void refresh(true)} />
          </TabsContent>
          <TabsContent value="corrections" className="mt-6">
            <CorrectionsReviewTab role="doctor" />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
