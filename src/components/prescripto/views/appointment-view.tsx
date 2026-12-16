"use client"

import { useEffect, useMemo, useState } from "react"
import { motion } from "framer-motion"
import { ArrowLeft, BadgeCheck, Loader2, MapPin, Stethoscope } from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import { useDoctors } from "@/hooks/use-doctors"
import { DoctorCard } from "@/components/prescripto/doctor-card"
import { doctorStatus, isSlotStarted, slotAllowedForDoctor, hoursLabel } from "@/lib/availability"
import type { PublicDoctor } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const
const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const
const TIME_SLOTS = Array.from({ length: 14 }, (_, i) => `${8 + i}:00`)
const DAY_COUNT = 7

function formatSlotDate(d: Date): string {
  return `${d.getDate()}_${d.getMonth() + 1}_${d.getFullYear()}`
}

const STATUS_TONE_CLASS: Record<string, string> = {
  open: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  closed: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  off: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  paused: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  offline: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  unapproved: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
}

export function AppointmentView() {
  const selectedDoctorId = useAppStore((s) => s.selectedDoctorId)
  const token = useAppStore((s) => s.token)
  const go = useAppStore((s) => s.go)
  const { doctors } = useDoctors()

  // Track which doctor id this view is currently showing so we can reset the
  // date/time pickers cleanly when the user opens a different doctor without
  // leaving the appointment view.
  const [trackedDoctorId, setTrackedDoctorId] = useState<string | null>(selectedDoctorId)
  const [doctor, setDoctor] = useState<PublicDoctor | null>(null)
  const [loadingDoctor, setLoadingDoctor] = useState<boolean>(() => !!selectedDoctorId)
  const [notFound, setNotFound] = useState<boolean>(() => !selectedDoctorId)
  const [dateIndex, setDateIndex] = useState(0)
  const [slotTime, setSlotTime] = useState("")
  const [booking, setBooking] = useState(false)

  // Modern "adjust state during render" pattern: reset everything when the
  // selected doctor changes. Avoids the set-state-in-effect code smell.
  if (selectedDoctorId !== trackedDoctorId) {
    setTrackedDoctorId(selectedDoctorId)
    setDoctor(null)
    setLoadingDoctor(!!selectedDoctorId)
    setNotFound(!selectedDoctorId)
    setDateIndex(0)
    setSlotTime("")
    setBooking(false)
  }

  // Fetch the doctor. Try the API first, fall back to the cached list.
  useEffect(() => {
    if (!trackedDoctorId) return
    let active = true
    api
      .getDoctor(trackedDoctorId)
      .then((d) => {
        if (!active) return
        setDoctor(d)
        setNotFound(false)
      })
      .catch(() => {
        if (!active) return
        const fallback = doctors.find((d) => d.id === trackedDoctorId)
        if (fallback) {
          setDoctor(fallback)
          setNotFound(false)
        } else {
          setNotFound(true)
        }
      })
      .finally(() => {
        if (active) setLoadingDoctor(false)
      })
    return () => {
      active = false
    }
  }, [trackedDoctorId, doctors])

  // Build the next 7 days starting today.
  const days = useMemo(() => {
    const today = new Date()
    return Array.from({ length: DAY_COUNT }, (_, i) => {
      const d = new Date(today)
      d.setDate(today.getDate() + i)
      return {
        slotDate: formatSlotDate(d),
        dayName: DAY_LABELS[d.getDay()],
        dayNumber: d.getDate(),
        month: MONTH_LABELS[d.getMonth()],
      }
    })
  }, [])

  // v78: "Related doctors" — same speciality, excluding the one on screen.
  // Derived from the shared cached list (useDoctors), so opening a profile
  // directly still fills the section a beat later once the list resolves.
  const relatedDoctors = useMemo(() => {
    if (!doctor) return []
    return doctors
      .filter((d) => d.speciality === doctor.speciality && d.id !== doctor.id)
      .slice(0, 4)
  }, [doctor, doctors])

  const slotDate = days[dateIndex]?.slotDate ?? formatSlotDate(new Date())
  const bookedSlots = doctor?.slotsBooked?.[slotDate] ?? []
  const status = doctor
    ? doctorStatus(doctor.workingHours, doctor.available, doctor.paused, doctor.approved)
    : null
  // ── QA fix (UI-02): a doctor being CLOSED RIGHT NOW (evenings/nights/weekends)
  // must not block booking FUTURE slots — the backend allows it and the slot grid
  // already disables past/off-hours times per day. Only hard blocks (paused,
  // offline, unapproved) disable the Book button, mirroring the API contract.
  const bookingHardBlocked =
    status?.tone === "paused" || status?.tone === "offline" || status?.tone === "unapproved"

  const handleBook = async () => {
    if (!doctor) return
    if (!token) {
      toast.info("Please log in to book an appointment.")
      go("login")
      return
    }
    if (!slotTime) {
      toast.info("Please pick a time slot first.")
      return
    }
    setBooking(true)
    try {
      // Step 1: Create Razorpay order
      const orderRes = await fetch("/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json", token },
        body: JSON.stringify({ doctorId: doctor.id, slotDate, slotTime }),
      })
      const order = await orderRes.json()
      if (!order.success) throw new Error(order.message || "Could not initiate payment.")

      // Step 2: Load Razorpay checkout script
      await new Promise<void>((resolve, reject) => {
        if ((window as any).Razorpay) return resolve()
        const script = document.createElement("script")
        script.src = "https://checkout.razorpay.com/v1/checkout.js"
        script.onload = () => resolve()
        script.onerror = () => reject(new Error("Failed to load payment gateway."))
        document.body.appendChild(script)
      })

      // Step 3: Open Razorpay checkout
      const rzp = new (window as any).Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: "SymptoRoute",
        description: `Appointment with ${order.doctorName}`,
        order_id: order.orderId,
        prefill: { name: "", email: "" },
        theme: { color: "#06b6d4" },
        handler: async (response: any) => {
          // Step 4: Verify payment + create appointment
          try {
            const verifyRes = await fetch("/api/payment/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json", token },
              body: JSON.stringify({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
                doctorId: doctor.id, slotDate, slotTime,
              }),
            })
            const data = await verifyRes.json()
            if (!data.success) throw new Error(data.message)
            toast.success(data.message || "Payment successful! Appointment booked.")
            go("my-appointments")
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Payment verification failed.")
          } finally {
            setBooking(false)
          }
        },
        modal: {
          ondismiss: () => {
            toast.info("Payment cancelled. No charge was made.")
            setBooking(false)
          },
        },
      })
      rzp.open()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not initiate payment.")
      setBooking(false)
    }
  }

  // No doctor selected or could not be found.
  if (!selectedDoctorId || notFound) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center"
        >
          <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
            <Stethoscope className="h-7 w-7" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-foreground">No doctor selected</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Pick a doctor from our directory to view their profile and available booking slots.
            </p>
          </div>
          <Button type="button" onClick={() => go("doctors")} className="gap-2">
            <Stethoscope className="h-4 w-4" /> Browse doctors
          </Button>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      {/* ── Doctor header (with loading skeleton) ────────────────────── */}
      {loadingDoctor ? (
        <div className="rounded-2xl border border-border bg-card p-6">
          <div className="flex flex-col gap-6 sm:flex-row">
            <Skeleton className="h-32 w-32 shrink-0 rounded-2xl" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-16 w-full" />
            </div>
          </div>
        </div>
      ) : doctor ? (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-6 sm:flex-row"
        >
          <img
            src={doctor.image}
            alt={`Portrait of ${doctor.name}`}
            className="h-32 w-32 shrink-0 rounded-2xl border-2 border-primary/10 object-cover"
          />
          <div className="flex-1 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold text-foreground">{doctor.name}</h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <BadgeCheck className="h-3.5 w-3.5" /> Verified
                </span>
                {status && (
                  <Badge className={cn("border-0 font-medium", STATUS_TONE_CLASS[status.tone] || "bg-muted text-muted-foreground")}>
                    {status.label}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-sm font-medium text-primary">
                {doctor.degree} — {doctor.speciality}
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-foreground">
                {doctor.experience} yrs experience
              </span>
              <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                ₹{doctor.fees} consultation
              </span>
              <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-foreground">
                {hoursLabel(doctor.workingHours)}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-muted-foreground">{doctor.about}</p>

            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <address className="not-italic">
                {doctor.address1}
                {doctor.address2 ? `, ${doctor.address2}` : ""}
              </address>
            </div>
          </div>
        </motion.section>
      ) : null}

      {/* ── Booking slots ───────────────────────────────────────────── */}
      <section className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Booking slots</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick a day and a time that works for you. Already-booked, past, and out-of-hours slots are disabled.
          </p>
        </div>

        {/* Date picker — next 7 days */}
        <div
          className="prescripto-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-2"
          role="radiogroup"
          aria-label="Pick a day"
        >
          {days.map((d, i) => {
            const active = i === dateIndex
            return (
              <button
                key={d.slotDate}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`${d.dayName}, ${d.dayNumber} ${d.month}`}
                onClick={() => {
                  setDateIndex(i)
                  setSlotTime("")
                }}
                className={cn(
                  "flex w-20 shrink-0 flex-col items-center rounded-xl border py-3 transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:border-primary/40"
                )}
              >
                <span className="text-xs font-medium uppercase tracking-wide">{d.dayName}</span>
                <span className="text-lg font-semibold leading-tight">{d.dayNumber}</span>
                <span className="text-xs opacity-75">{d.month}</span>
              </button>
            )
          })}
        </div>

        {/* Time slots — 10:00 → 19:00, filtered by working hours & past status */}
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Pick a time">
          {TIME_SLOTS.map((t) => {
            const isBooked = bookedSlots.includes(t)
            // Disable past slots (e.g. at 8:37 PM, 10:00 AM today is past)
            const isPast = isSlotStarted(slotDate, t)
            // Disable slots outside this doctor's working hours/days
            const isOffHours = doctor
              ? !slotAllowedForDoctor(doctor.workingHours, slotDate, t)
              : false
            const isDisabled = isBooked || isPast || isOffHours
            const isSelected = slotTime === t
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={isPast ? `${t} (past)` : isOffHours ? `${t} (off hours)` : `Book ${t}`}
                disabled={isDisabled}
                onClick={() => setSlotTime(t)}
                className={cn(
                  "rounded-full border px-5 py-2 text-sm font-medium transition-colors",
                  isDisabled &&
                    "cursor-not-allowed border-border bg-muted text-muted-foreground/50 line-through",
                  !isDisabled &&
                    isSelected &&
                    "border-primary bg-primary text-primary-foreground",
                  !isDisabled &&
                    !isSelected &&
                    "border-border bg-card text-foreground hover:border-primary/40"
                )}
              >
                {t}{isPast && <span className="ml-1 text-[10px] opacity-70">past</span>}
                {isOffHours && !isPast && <span className="ml-1 text-[10px] opacity-70">off</span>}
              </button>
            )
          })}
        </div>

        {/* Book action */}
        <div className="flex flex-col items-start gap-2">
          <Button
            type="button"
            onClick={handleBook}
            disabled={booking || loadingDoctor || !doctor || bookingHardBlocked}
            className="rounded-full bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {booking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Booking…
              </>
            ) : bookingHardBlocked ? (
              status?.tone === "paused" ? "Bookings paused by doctor" : "Doctor not available right now"
            ) : (
              "Book & Pay Now"
            )}
          </Button>
          <p className="text-xs text-muted-foreground">
            Secure online payment via Razorpay (UPI, Card, Net Banking).
            {status && !status.available && !bookingHardBlocked && (
              <span className="ml-1">Clinic is currently closed — future slots can still be booked.</span>
            )}
          </p>
        </div>
      </section>

      {/* ── Related doctors (v78: same speciality, one tap to switch) ── */}
      {doctor && relatedDoctors.length > 0 && (
        <section aria-labelledby="related-doctors-heading" className="space-y-5">
          <div>
            <h2 id="related-doctors-heading" className="text-xl font-semibold tracking-tight text-foreground">
              Related doctors
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              More {doctor.speciality} options on SymptoRoute — one tap to view their profile and slots.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {relatedDoctors.map((d, i) => (
              <DoctorCard key={d.id} doctor={d} index={i} />
            ))}
          </div>
        </section>
      )}

      {/* ── Browse other doctors ─────────────────────────────────────── */}
      <div className="pt-1">
        <Button
          type="button"
          variant="ghost"
          onClick={() => go("doctors")}
          className="gap-2 text-muted-foreground hover:text-foreground"
          aria-label="Back to all doctors"
        >
          <ArrowLeft className="h-4 w-4" /> Browse other doctors
        </Button>
      </div>
    </div>
  )
}
