"use client"

import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { Loader2 } from "lucide-react"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"

/* ────────────────────────────────────────────────────────────────────────────
 * REAL Google Sign-In (Google Identity Services) — v57.
 *
 * When a Google OAuth client ID is configured (Admin → Settings or the
 * GOOGLE_CLIENT_ID env var), the login page renders Google's OWN button:
 * clicking it opens Google's account picker (the browser's FedCM sheet or
 * an accounts.google.com popup) listing every Google account signed into
 * the browser. Picking an account returns a signed ID token, which the
 * parent exchanges at POST /api/auth/google (server-side JWT verification
 * → emailed OTP → /api/auth/google/verify → session).
 *
 * Without a client ID the component falls back to the previous behaviour
 * (a Google-styled button that opens the manual-email dialog), so the
 * flow degrades gracefully on unconfigured deployments.
 * ──────────────────────────────────────────────────────────────────────────── */

/* Minimal typings for the slice of the GIS API we use. */
type GoogleIdCredentialResponse = { credential?: string }

type GoogleIdApi = {
  initialize: (config: {
    client_id: string
    callback: (response: GoogleIdCredentialResponse) => void
    use_fedcm_for_prompt?: boolean
    cancel_on_tap_outside?: boolean
  }) => void
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: "dark" | "light" | "outline" | "filled_blue" | "filled_black"
      size?: "large" | "medium" | "small"
      text?: "signin_with" | "continue_with" | "signin" | "continue"
      shape?: "square" | "pill" | "circle" | "rounded"
      logo_alignment?: "left" | "center"
      width?: number
      locale?: string
    }
  ) => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } }
  }
}

/** Which mode the button is currently in. */
export type GoogleButtonMode = "checking" | "gis" | "fallback"

/* Module-level GSI script loader — remounts (stage changes in the login
 * view unmount/remount the form panel) never re-download the script. */
let gsiScript: Promise<void> | null = null

function loadGsiScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"))
  if (window.google?.accounts?.id) return Promise.resolve()
  if (!gsiScript) {
    gsiScript = new Promise<void>((resolve, reject) => {
      const el = document.createElement("script")
      el.src = "https://accounts.google.com/gsi/client"
      el.async = true
      el.defer = true
      el.onload = () => resolve()
      el.onerror = () => {
        gsiScript = null // allow a retry on a later mount
        reject(new Error("Couldn't load Google sign-in."))
      }
      document.head.appendChild(el)
    })
  }
  return gsiScript
}

/** The official multi-colour Google "G" mark (brand asset). */
export function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.611,20.083H42V20H24v8h11.3c-1.649,4.657-6.08,8-11.3,8c-6.627,0-12-5.373-12-12s5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24s8.955,20,20,20s20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z"
      />
      <path
        fill="#FF3D00"
        d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.202,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z"
      />
      <path
        fill="#1976D2"
        d="M43.611,20.083H42V20H24v8h11.3c-0.802,2.274-2.322,4.258-4.291,5.57l6.19,5.238C39.99,35.131,44,30.132,44,24C44,22.659,43.862,21.35,43.611,20.083z"
      />
    </svg>
  )
}

export function GoogleSignInButton({
  onCredential,
  onFallbackClick,
  onModeChange,
  className,
}: {
  /** Receives the signed Google ID token (JWT) after the user picks an account. */
  onCredential: (credential: string) => void
  /** Google isn't configured / couldn't load — open the manual-email dialog. */
  onFallbackClick: () => void
  /** Tells the parent which mode is live (drives the "different account" UX). */
  onModeChange?: (mode: GoogleButtonMode) => void
  className?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<GoogleButtonMode>("checking")

  // Latest-callback refs: GIS's initialize() closure is created once, but
  // the parent's handlers may change between renders.
  const credentialRef = useRef(onCredential)
  const fallbackRef = useRef(onFallbackClick)
  const modeRef = useRef(onModeChange)
  useEffect(() => {
    credentialRef.current = onCredential
    fallbackRef.current = onFallbackClick
    modeRef.current = onModeChange
  })

  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"

  // Probe the deployment's Google config, load the GIS script, initialize.
  useEffect(() => {
    let cancelled = false

    async function boot() {
      try {
        const data = await api.googleConfig()
        if (cancelled) return
        if (!data.configured || !data.clientId) throw new Error("not configured")

        await loadGsiScript()
        if (cancelled) return

        const gsi = window.google?.accounts?.id
        if (!gsi) throw new Error("GIS unavailable")

        gsi.initialize({
          client_id: data.clientId,
          callback: (response) => {
            if (response?.credential) credentialRef.current(response.credential)
          },
          // FedCM: on supporting browsers the click opens the NATIVE
          // account chooser with every signed-in Google account.
          use_fedcm_for_prompt: true,
          cancel_on_tap_outside: true,
        })
        setMode("gis")
      } catch {
        if (!cancelled) setMode("fallback")
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    modeRef.current?.(mode)
  }, [mode])

  // Render Google's official button (and keep it sized + themed).
  useEffect(() => {
    if (mode !== "gis") return
    const host = hostRef.current
    if (!host) return

    const paint = () => {
      const gsi = window.google?.accounts?.id
      const el = hostRef.current
      if (!gsi || !el) return
      // The host is a full-width block with a fixed height, so its own box
      // only changes on viewport resizes — observing it can't loop.
      const width = Math.min(400, Math.max(220, Math.round(el.clientWidth)))
      el.replaceChildren()
      gsi.renderButton(el, {
        theme: dark ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        logo_alignment: "left",
        width,
        locale: "en",
      })
    }

    paint()
    const ro = new ResizeObserver(paint)
    ro.observe(host)
    return () => ro.disconnect()
  }, [mode, dark])

  if (mode === "gis") {
    return (
      <div
        ref={hostRef}
        className={cn("flex h-11 w-full items-center justify-center", className)}
      />
    )
  }

  // "checking" (brief probe) and "fallback" (no client ID / script failed)
  // both render the Google-styled button; while checking it's inert so the
  // dialog never flashes open for deployments where GIS is about to load.
  return (
    <button
      type="button"
      disabled={mode === "checking"}
      onClick={() => fallbackRef.current()}
      className={cn(
        "flex h-11 w-full items-center justify-center gap-3 rounded-xl border border-input bg-card text-sm font-medium text-foreground shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-70",
        className
      )}
    >
      {mode === "checking" ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          Continue with Google
        </>
      ) : (
        <>
          <GoogleG className="h-5 w-5" />
          Continue with Google
        </>
      )}
    </button>
  )
}
