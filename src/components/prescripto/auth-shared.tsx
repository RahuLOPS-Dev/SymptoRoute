"use client"

/**
 * Shared building blocks for the auth experience, used by both the patient
 * login (login-view.tsx) and the doctor panel login (doctor-panel-view.tsx).
 * Extracted in v53; both screens moved to the center-stage layout in v58/v59.
 */

import { useEffect, useState, type ComponentProps, type ReactNode } from "react"
import { motion, useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"

/* ── Brand logo mark (pulse line in a gradient square) + wordmark ────────── */

export function BrandMark({ dark = false }: { dark?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        className={cn(
          "grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-violet-600 shadow-lg",
          dark && "shadow-sky-500/30"
        )}
      >
        <svg viewBox="0 0 48 48" className="h-5.5 w-5.5" fill="none" aria-hidden="true">
          <path
            d="M9 30 C 15 30, 15 18, 21 18 C 27 18, 27 30, 33 30 L 37 30"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="37" cy="30" r="3.2" fill="#ffffff" />
        </svg>
      </span>
      <span
        className={cn(
          "text-xl font-extrabold tracking-tight",
          dark ? "text-white" : "text-foreground"
        )}
      >
        Sympto<span className="text-wave">Route</span>
      </span>
    </span>
  )
}

/* ── Patient-monitor style ECG trace that sweeps in a loop ───────────────── */

const ECG_PATH =
  "M0 60 L60 60 L75 60 L85 42 L95 60 L130 60 L142 60 L158 20 L172 88 L186 38 L196 60 L240 60 L255 60 L265 48 L275 60 L320 60 L335 60 L345 42 L355 60 L390 60 L402 60 L418 20 L432 88 L446 38 L456 60 L500 60 L515 60 L525 48 L535 60 L640 60"

/**
 * ECG trace drawn with the theme's primary color via currentColor, so it
 * sits cleanly on a regular page surface in both light and dark mode.
 */
export function EcgLine({ reduced }: { reduced: boolean }) {
  return (
    <svg
      viewBox="0 16 640 76"
      className="h-12 w-full text-primary"
      fill="none"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      <path d={ECG_PATH} stroke="currentColor" strokeOpacity={0.16} strokeWidth={2} />
      {reduced ? (
        <path
          d={ECG_PATH}
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      ) : (
        <motion.path
          d={ECG_PATH}
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 3.6, repeat: Infinity, ease: "linear" }}
        />
      )}
    </svg>
  )
}

/* ── Animated number that counts up on mount (ease-out cubic) ────────────── */

export function CountUp({ to, suffix = "" }: { to: number; suffix?: string }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const dur = 1400
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur)
      setN(Math.round((1 - Math.pow(1 - p, 3)) * to))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return (
    <>
      {n}
      {suffix}
    </>
  )
}

/** Reduced-motion helper so both auth screens respect the user's setting. */
export function usePrefersReducedMotion(): boolean {
  return useReducedMotion() ?? false
}

/* ── Input with a leading icon that lights up while focused ──────────────── */

export function IconInput({
  id,
  icon,
  trailing,
  ...props
}: ComponentProps<"input"> & {
  id: string
  icon: ReactNode
  trailing?: ReactNode
}) {
  const [focused, setFocused] = useState(false)
  return (
    <div className="relative">
      <span
        className={cn(
          "pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 transition-colors duration-200",
          focused ? "text-primary" : "text-muted-foreground/60"
        )}
        aria-hidden="true"
      >
        {icon}
      </span>
      <input
        data-slot="input"
        id={id}
        {...props}
        className={cn(
          "flex h-11 w-full min-w-0 rounded-xl border border-input bg-transparent px-3 py-1 pl-10 text-base shadow-xs transition-[color,border-color,box-shadow] outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
          trailing && "pr-11",
          focused && "border-primary/50",
          props.className
        )}
        onFocus={(e) => {
          setFocused(true)
          props.onFocus?.(e)
        }}
        onBlur={(e) => {
          setFocused(false)
          props.onBlur?.(e)
        }}
      />
      {trailing && (
        <span className="absolute right-1.5 top-1/2 z-10 -translate-y-1/2">
          {trailing}
        </span>
      )}
    </div>
  )
}

/* ── CTA button ───────────────────────────────────────────────────────────── */

/**
 * Auth CTA — a flat primary-colored button in the app's design system,
 * theme-safe on light and dark surfaces. (Historical name kept.)
 */
export function ShineButton({
  children,
  disabled,
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      {...props}
      disabled={disabled}
      className={cn(
        "relative mt-1 h-11 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-200",
        "hover:bg-primary/90 active:scale-[0.99]",
        "disabled:pointer-events-none disabled:opacity-60",
        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        props.className
      )}
    >
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </button>
  )
}
