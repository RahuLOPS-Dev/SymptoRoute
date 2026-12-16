"use client"

import { motion } from "framer-motion"
import { Star, MapPin } from "lucide-react"
import { useAppStore } from "@/store/app-store"
import { Badge } from "@/components/ui/badge"
import { doctorStatus } from "@/lib/availability"
import type { PublicDoctor } from "@/lib/types"
import { cn } from "@/lib/utils"

const STATUS_TONE_CLASS: Record<string, string> = {
  open: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  closed: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  off: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  paused: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  offline: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  unapproved: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
}

const STATUS_DOT_CLASS: Record<string, string> = {
  open: "bg-emerald-500",
  closed: "bg-amber-500",
  off: "bg-zinc-400",
  paused: "bg-orange-500",
  offline: "bg-zinc-400",
  unapproved: "bg-rose-500",
}

export function DoctorCard({ doctor, index = 0 }: { doctor: PublicDoctor; index?: number }) {
  const openDoctor = useAppStore((s) => s.openDoctor)
  const status = doctorStatus(doctor.workingHours, doctor.available, doctor.paused, doctor.approved)

  return (
    <motion.button
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.04, 0.4), ease: "easeOut" }}
      whileHover={{ y: -2 }}
      onClick={() => openDoctor(doctor.id)}
      className="group flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition-all duration-200 hover:shadow-lg hover:border-primary/30"
    >
      {/* Avatar / image area */}
      <div className="relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-primary/10 via-primary/5 to-transparent pt-7 pb-5">
        <div className="bg-grid-pattern absolute inset-0 opacity-40" />
        <div className="relative">
          <div className="absolute -inset-1.5 rounded-full bg-primary/20 blur-md transition-opacity group-hover:opacity-80" />
          <img
            src={doctor.image}
            alt={`Portrait of ${doctor.name}`}
            className="relative h-24 w-24 rounded-full border-4 border-background object-cover shadow-sm transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </div>
        <Badge
          className={cn(
            "absolute right-3 top-3 border-0 font-medium",
            STATUS_TONE_CLASS[status.tone] || "bg-muted text-muted-foreground"
          )}
        >
          <span className={cn("mr-1 h-1.5 w-1.5 rounded-full", STATUS_DOT_CLASS[status.tone] || "bg-muted-foreground")} />
          {status.label}
        </Badge>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-2 px-5 pb-5 pt-3">
        <h3 className="text-base font-semibold leading-tight text-foreground">{doctor.name}</h3>
        <p className="text-sm font-medium text-primary">{doctor.speciality}</p>
        <p className="line-clamp-2 text-xs text-muted-foreground">{doctor.degree}</p>

        <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {doctor.experience} yrs exp
          </span>
          <span className="flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" />
            <span className="max-w-[8rem] truncate">{doctor.address2}</span>
          </span>
        </div>

        <div className="mt-2 flex items-baseline justify-between border-t border-border/70 pt-3">
          <div>
            <span className="text-lg font-bold text-foreground">₹{doctor.fees}</span>
            <span className="ml-1 text-xs text-muted-foreground">consultation</span>
          </div>
          {status.available ? (
            <span className="text-xs font-medium text-primary transition-transform group-hover:translate-x-0.5">
              Book now →
            </span>
          ) : (
            <span className="text-xs font-medium text-muted-foreground/60">
              {status.label === "Closed" ? "Closed now" : status.label}
            </span>
          )}
        </div>
      </div>
    </motion.button>
  )
}
