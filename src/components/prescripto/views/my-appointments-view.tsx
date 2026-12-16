"use client"

import { useCallback, useEffect, useState } from "react"
import { motion } from "framer-motion"
import {
  CalendarCheck,
  CalendarDays,
  Loader2,
  LogIn,
  MapPin,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import type { Appointment } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { cn } from "@/lib/utils"

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const

function readableDate(slotDate: string): string {
  const [d, m, y] = String(slotDate).split("_")
  if (d && m && y) return `${d} ${MONTHS[+m - 1]} ${y}`
  return slotDate
}

type StatusKey = "cancelled" | "completed" | "upcoming" | "missed"

/**
 * Decide whether a past, un-completed appointment should show as "Missed".
 *
 * An appointment is "missed" if its slot has fully elapsed (the end of its
 * hour has passed) AND it was never cancelled or marked complete. This catches
 * the "booked tomorrow, now it's the day after tomorrow" edge case.
 *
 * slotDate is "d_m_yyyy" (single-digit day/month, NOT zero-padded).
 * slotTime is "H:00" (10:00..19:00).
 */
function isSlotInPast(slotDate: string, slotTime: string): boolean {
  const parts = slotDate.split("_")
  if (parts.length !== 3) return false
  const day = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10) // 1-12
  const year = parseInt(parts[2], 10)
  const hour = parseInt(String(slotTime).split(":")[0], 10) // 10-19
  if (!day || !month || !year || isNaN(hour)) return false
  // Slot end: that day at HH:00 + 1 hour. month is 1-indexed in slotDate, Date() expects 0-indexed.
  const slotEnd = new Date(year, month - 1, day, hour + 1, 0, 0, 0)
  return slotEnd.getTime() < Date.now()
}

function statusOf(a: Appointment): StatusKey {
  if (a.cancelled) return "cancelled"
  if (a.isCompleted) return "completed"
  // Past + not cancelled + not completed → the patient missed it (or the
  // doctor forgot to mark it complete). Show as "Missed" instead of "Upcoming".
  if (isSlotInPast(a.slotDate, a.slotTime)) return "missed"
  return "upcoming"
}

const STATUS_STYLES: Record<StatusKey, string> = {
  cancelled:
    "bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 border-rose-500/20",
  completed:
    "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400 border-emerald-500/20",
  upcoming:
    "bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary border-primary/20",
  missed:
    "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400 border-amber-500/20",
}

const STATUS_LABEL: Record<StatusKey, string> = {
  cancelled: "Cancelled",
  completed: "Completed",
  upcoming: "Upcoming",
  missed: "Missed",
}

export function MyAppointmentsView() {
  const token = useAppStore((s) => s.token)
  const go = useAppStore((s) => s.go)

  // Lazy initialiser — only start loading if we actually have a token.
  const [loading, setLoading] = useState<boolean>(() => Boolean(token))
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [cancellingId, setCancellingId] = useState<string | null>(null)

  const fetchAppointments = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.listAppointments()
      // Newest first — server returns them in createdAt order; reverse for
      // a "most recent at top" reading order.
      setAppointments([...list].reverse())
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Could not load your appointments."
      )
      setAppointments([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }
    void fetchAppointments()
  }, [token, fetchAppointments])

  const handleCancel = async (appointmentId: string) => {
    setCancellingId(appointmentId)
    try {
      const data = await api.cancelAppointment(appointmentId)
      toast.success(data.message || "Appointment cancelled.")
      // Optimistically mark cancelled in local state so the UI flips
      // instantly; the next full fetch will confirm it.
      setAppointments((prev) =>
        prev.map((a) =>
          a.id === appointmentId ? { ...a, cancelled: true } : a
        )
      )
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Could not cancel the appointment."
      )
    } finally {
      setCancellingId(null)
    }
  }

  // ── Auth gate ──────────────────────────────────────────────────────
  if (!token && !loading) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mx-auto my-6 flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm"
      >
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-primary/10 text-primary">
          <LogIn className="h-6 w-6" />
        </span>
        <h1 className="text-xl font-semibold text-foreground sm:text-2xl">
          Please log in to view your appointments
        </h1>
        <p className="text-sm text-muted-foreground">
          Your booked, completed and cancelled appointments will appear here once
          you&apos;re signed in.
        </p>
        <Button onClick={() => go("login")} className="mt-2 gap-2">
          <LogIn className="h-4 w-4" /> Log in
        </Button>
      </motion.div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          My appointments
        </h1>
        <p className="text-sm text-muted-foreground">
          {loading
            ? "Loading your appointments…"
            : appointments.length === 0
              ? "You haven't booked any appointments yet."
              : `You have ${appointments.length} appointment${appointments.length === 1 ? "" : "s"} on record.`}
        </p>
      </header>

      {/* ── Loading skeleton ─────────────────────────────────────────── */}
      {loading ? (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row"
            >
              <Skeleton className="h-20 w-20 shrink-0 rounded-2xl" />
              <div className="flex-1 space-y-3">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-3 w-36" />
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <Skeleton className="h-6 w-24 rounded-full" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-8 w-32 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : appointments.length === 0 ? (
        // ── Empty state ──────────────────────────────────────────────
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center"
        >
          <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
            <CalendarDays className="h-7 w-7" />
          </span>
          <h2 className="text-lg font-semibold text-foreground">
            You have no appointments yet.
          </h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            Browse our directory of verified specialists and book your first
            appointment in under a minute.
          </p>
          <Button
            type="button"
            onClick={() => go("doctors")}
            className="mt-1 gap-2"
          >
            <CalendarCheck className="h-4 w-4" /> Book your first appointment
          </Button>
        </motion.div>
      ) : (
        // ── Appointment list ────────────────────────────────────────
        <div className="flex flex-col gap-4">
          {appointments.map((a, i) => {
            const status = statusOf(a)
            // Can only cancel a genuinely upcoming appointment — not one
            // that's already completed, cancelled, or whose slot has passed.
            const canCancel = status === "upcoming"
            const isCancelling = cancellingId === a.id
            return (
              <motion.article
                key={a.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.35,
                  delay: Math.min(i * 0.05, 0.4),
                  ease: "easeOut",
                }}
                className={cn(
                  "flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row",
                  a.cancelled && "opacity-75"
                )}
              >
                {/* Doctor avatar */}
                <img
                  src={a.doctorImage}
                  alt={`Portrait of ${a.doctorName}`}
                  className="h-20 w-20 shrink-0 rounded-2xl border-2 border-primary/10 object-cover"
                />

                {/* Middle: doctor info + appointment details */}
                <div className="flex-1 space-y-2.5">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      {a.doctorName}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {a.doctorSpeciality}
                      {a.doctorDegree ? ` · ${a.doctorDegree}` : ""}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      Address
                    </p>
                    <p className="flex items-start gap-1.5 text-sm text-foreground">
                      <MapPin
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="not-italic">
                        {a.doctorAddress1}
                        {a.doctorAddress2 ? `, ${a.doctorAddress2}` : ""}
                      </span>
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      Date &amp; time
                    </p>
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <CalendarCheck
                        className="h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      {readableDate(a.slotDate)} · {a.slotTime}
                    </p>
                  </div>
                </div>

                {/* Right: status, fee, cancel action */}
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                      STATUS_STYLES[status]
                    )}
                  >
                    {STATUS_LABEL[status]}
                  </span>
                  <p className="text-sm text-muted-foreground">
                    ₹{a.amount} · Pay at clinic
                  </p>

                  {status === "missed" && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      This appointment&apos;s time has passed. Book a new slot if you still need care.
                    </p>
                  )}

                  {canCancel && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={isCancelling}
                          className="gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10"
                        >
                          {isCancelling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <X className="h-3.5 w-3.5" />
                          )}
                          Cancel appointment
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Cancel this appointment?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This will free up the slot for other patients. You
                            can always book a new slot later.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel disabled={isCancelling}>
                            Keep appointment
                          </AlertDialogCancel>
                          <AlertDialogAction
                            disabled={isCancelling}
                            onClick={(e) => {
                              e.preventDefault()
                              void handleCancel(a.id)
                            }}
                            className="bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-700"
                          >
                            {isCancelling ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              "Yes, cancel it"
                            )}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </motion.article>
            )
          })}
        </div>
      )}
    </div>
  )
}
