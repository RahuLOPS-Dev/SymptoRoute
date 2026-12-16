"use client"

import * as React from "react"
import { Phone, Ambulance, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  INDIAN_EMERGENCY_NUMBERS,
  AI_DISCLAIMER,
  SEVERE_RED_FLAGS,
} from "@/lib/emergency"
import { cn } from "@/lib/utils"

type Variant = "compact" | "full"

/**
 * EmergencyBanner — a persistent red-flag reminder shown on the symptom
 * checker. It tells the patient NOT to rely on AI alone and lists the
 * Indian emergency numbers (108 / 112 / 102 / 1070 + local Prayagraj
 * fallbacks) with one-tap `tel:` links.
 */
export function EmergencyBanner({
  variant = "full",
  className,
}: {
  variant?: Variant
  className?: string
}) {
  const [open, setOpen] = React.useState(false)

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-rose-200 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/10",
        className
      )}
    >
      {/* Headline row */}
      <div className="flex items-start gap-3 p-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
          <AlertTriangle className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <p className="text-sm font-semibold text-rose-900 dark:text-rose-100">
            Emergency? Don&apos;t wait — call an ambulance now.
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-rose-700 dark:text-rose-200/90">
            {AI_DISCLAIMER}
          </p>
        </div>
      </div>

      {/* Primary call buttons — always visible */}
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <a href="tel:108">
          <Button size="sm" variant="destructive" className="gap-1.5">
            <Ambulance className="h-4 w-4" /> Ambulance 108
          </Button>
        </a>
        <a href="tel:112">
          <Button size="sm" variant="destructive" className="gap-1.5">
            <Phone className="h-4 w-4" /> Emergency 112
          </Button>
        </a>
      </div>

      {variant === "full" && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <button className="flex w-full items-center justify-between gap-2 border-t border-rose-200 px-4 py-2 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-500/30 dark:text-rose-200 dark:hover:bg-rose-500/15">
              <span>See all Indian emergency numbers + severe-red-flag signs</span>
              {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="space-y-3 px-4 pb-4 pt-1">
              {/* All numbers.
                  grid-cols-1 = minmax(0, 1fr): without it the implicit auto
                  track sizes to the truncate note's nowrap min-content
                  (~900px), overflowing the banner and pushing the call
                  badges past the overflow-hidden edge — numbers invisible. */}
              <div className="grid grid-cols-1 gap-2">
                {INDIAN_EMERGENCY_NUMBERS.map((n) => (
                  <a
                    key={n.number}
                    href={n.href}
                    className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-card px-3 py-2 transition-colors hover:border-rose-400 hover:bg-rose-50 dark:border-rose-500/30 dark:hover:bg-rose-500/15"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">{n.label}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{n.note}</p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">
                      <Phone className="h-3 w-3" /> {n.number}
                    </span>
                  </a>
                ))}
              </div>
              <p className="text-[11px] text-rose-700 dark:text-rose-200/90">
                If the primary number doesn&apos;t connect, try the next one in the list.
                Keep trying — never wait during a medical emergency.
              </p>

              {/* Severe red-flag list */}
              <div className="rounded-xl border border-rose-200 bg-card p-3 dark:border-rose-500/30">
                <p className="text-xs font-semibold text-rose-700 dark:text-rose-200">
                  Call an ambulance immediately if you notice any of these:
                </p>
                <ul className="mt-2 grid gap-1">
                  {SEVERE_RED_FLAGS.map((s) => (
                    <li key={s} className="flex items-start gap-1.5 text-xs text-foreground">
                      <span className="mt-0.5 text-rose-500">•</span>
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
