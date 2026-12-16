"use client"

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import {
  AnimatePresence,
  motion,
  type Variants,
} from "framer-motion"
import {
  Activity,
  ArrowLeft,
  Cake,
  CalendarCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RotateCw,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import {
  GoogleButtonMode,
  GoogleG,
  GoogleSignInButton,
} from "@/components/prescripto/google-signin"
import {
  BrandMark,
  EcgLine,
  IconInput,
  ShineButton,
  usePrefersReducedMotion,
} from "@/components/prescripto/auth-shared"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { cn } from "@/lib/utils"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Mirrors the server's OTP_RESEND_COOLDOWN (src/lib/otp.ts). */
const RESEND_COOLDOWN_S = 20

type AuthTab = "otp" | "password"
/** Which flow the currently-entered code belongs to (drives copy + verify fn). */
type CodeIntent = "login" | "pw-login" | "pw-register" | "google" | "pw-reset"
/** Where in the (multi-step) auth journey the right panel is. */
type Stage =
  | "form" // tab-specific first step (email form / login form / signup about-you)
  | "signup-credentials" // signup step 2 — email + password
  | "code" // shared 6-digit code step (auto-verifies)
  | "reset-email" // forgot password — ask for the account email
  | "reset-code" // forgot password — collect the code (no server call yet)
  | "reset-newpw" // forgot password — choose the new password

/* ────────────────────────────────────────────────────────────────────────────
 * Login view — centered-stage redesign (v51 → v56):
 *
 *  The auth card sits dead-center on a single page surface. The brand
 *  info that used to be cramped into the left panel now spreads across
 *  the whole page and nothing overlaps anything:
 *  - top bar: brand mark left, actions right
 *  - xl+: headline + intro flank the card on the left, the feature list
 *    on the right (own grid columns, zero overlap)
 *  - md→xl: compact centered headline above the card
 *  - footer: full-width ECG trace with the stats spread beneath it
 *
 *  (Shared visual primitives live in auth-shared.tsx, reused by the doctor
 *  panel login since v53.)
 *
 *  The form itself keeps the v54 rules — EVERY path is OTP-verified:
 *  - Email code (default): passwordless. Email (+ optional name) → 6-digit
 *    code by email → verify. First success creates the account.
 *  - Password: credentials first, then an emailed code confirms them —
 *    for BOTH sign-in and account creation (the account only exists after
 *    the code is confirmed).
 *  - Forgot password: email → reset code → new password (code + password
 *    verified together in one request).
 *  - Continue with Google: Google-styled dialog collects the address →
 *    emailed code → signed in.
 *  - Owner directive: the UI shows NOTHING about backend rate limits,
 *    attempt budgets or code lifetimes. Errors stay generic.
 * ──────────────────────────────────────────────────────────────────────────── */

// ── helpers ──────────────────────────────────────────────────────────────────

const PW_LABELS = ["", "Weak", "Fair", "Good", "Strong"] as const
const PW_COLORS = [
  "",
  "bg-red-400",
  "bg-amber-400",
  "bg-lime-400",
  "bg-emerald-400",
] as const

function pwScore(pw: string): number {
  if (!pw) return 0
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++
  return Math.min(s, 4)
}

/** Custom segmented tab switcher with a sliding pill indicator. */
function TabSwitch({
  tab,
  onChange,
}: {
  tab: AuthTab
  onChange: (t: AuthTab) => void
}) {
  const tabs: { id: AuthTab; label: string; icon: ReactNode }[] = [
    { id: "otp", label: "Email code", icon: <Mail className="h-4 w-4" /> },
    { id: "password", label: "Password", icon: <Lock className="h-4 w-4" /> },
  ]
  return (
    <div
      role="tablist"
      aria-label="Sign-in method"
      className="grid grid-cols-2 rounded-xl bg-muted p-1"
    >
      {tabs.map((t) => {
        const active = tab === t.id
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(t.id)}
            className="relative flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {active && (
              <motion.span
                layoutId="auth-tab-pill"
                className="absolute inset-0 rounded-lg border border-border/50 bg-card shadow-sm"
                transition={{ type: "spring", stiffness: 400, damping: 34 }}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex items-center gap-2 transition-colors duration-200",
                active ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.icon}
              {t.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Segmented gender picker with a sliding pill (signup step 1). */
function GenderPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const options = ["Male", "Female", "Other"]
  return (
    <div role="radiogroup" aria-label="Gender" className="grid grid-cols-3 gap-2">
      {options.map((g) => {
        const active = value === g
        return (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(g)}
            className="relative flex h-11 items-center justify-center rounded-xl border border-input text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {active && (
              <motion.span
                layoutId="gender-pill"
                className="absolute inset-0 rounded-xl border border-primary/50 bg-primary/10 shadow-sm"
                transition={{ type: "spring", stiffness: 400, damping: 34 }}
              />
            )}
            <span
              className={cn(
                "relative z-10 transition-colors duration-200",
                active ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {g}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Three-chip progress indicator for the multi-step signup. */
function SignupSteps({ current }: { current: 1 | 2 | 3 }) {
  const steps = ["About you", "Login details", "Verify email"]
  return (
    <ol
      aria-label="Signup progress"
      className="flex items-center justify-center gap-1.5"
    >
      {steps.map((label, i) => {
        const n = i + 1
        const state = n < current ? "done" : n === current ? "now" : "todo"
        return (
          <li key={label} className="flex items-center gap-1.5">
            {i > 0 && (
              <span aria-hidden="true" className="h-px w-4 bg-border sm:w-6" />
            )}
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
                state === "now" && "bg-primary/10 text-primary",
                state === "done" && "text-muted-foreground",
                state === "todo" && "text-muted-foreground/60"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid h-4 w-4 place-items-center rounded-full text-[9px] font-bold",
                  state === "now"
                    ? "bg-primary text-primary-foreground"
                    : state === "done"
                      ? "bg-primary/20 text-primary"
                      : "bg-muted text-muted-foreground"
                )}
              >
                {state === "done" ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  n
                )}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/* ── Page info — brand content spread around the centered card ───────────── */

const SIDE_FEATURES = [
  {
    icon: Activity,
    title: "Smart symptom routing",
    text: "Describe how you feel in plain words. AI maps it to the right speciality.",
  },
  {
    icon: ShieldCheck,
    title: "Verified doctors only",
    text: "Every profile is credential-checked before it can accept a booking.",
  },
  {
    icon: CalendarCheck,
    title: "Instant booking",
    text: "Pick a slot and confirm. No phone calls, no waiting rooms.",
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

/* ── shared 6-digit code step ─────────────────────────────────────────────── */

/** Gmail (and its googlemail twin) is the one provider we KNOW
 *  spam-folders mail from unauthenticated senders like our direct-MX
 *  fallback — so Gmail users get an explicit, actionable hint instead of
 *  the generic one. */
function isGmailAddress(email: string): boolean {
  return /@(gmail|googlemail)\.com$/i.test(email.trim())
}

function CodeStep({
  email,
  code,
  onCodeChange,
  verifying,
  sending,
  onBack,
  backLabel,
  onResend,
}: {
  email: string
  code: string
  onCodeChange: (v: string) => void
  verifying: boolean
  sending: boolean
  onBack: () => void
  backLabel: string
  /** Re-runs step 1. May resolve to false when no new code went out
   *  (delivery failure) — only a TRUE result restarts the cooldown. */
  onResend: () => boolean | void | Promise<boolean | void>
}) {
  // Resend cooldown mirrors the server's 20s gap (owner directive: at least
  // 2-3 tries). It starts on mount — a code was just sent — and restarts
  // only after a resend that actually ISSUED a new code; a failed send keeps
  // the button free so the user can retry immediately.
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S)
  useEffect(() => {
    if (cooldown <= 0) return
    const t = setInterval(() => setCooldown((c) => c - 1), 1000)
    return () => clearInterval(t)
  }, [cooldown])

  async function handleResend() {
    const ok = await onResend()
    if (ok) setCooldown(RESEND_COOLDOWN_S)
  }

  return (
    <div className="grid gap-5">
      <p className="text-center text-sm text-muted-foreground">
        Type the 6-digit code we emailed to{" "}
        <span className="font-medium text-foreground">{email}</span>
      </p>

      <div className="flex flex-col items-center">
        <InputOTP
          maxLength={6}
          value={code}
          onChange={onCodeChange}
          disabled={verifying}
          autoFocus
        >
          <InputOTPGroup>
            {[0, 1, 2].map((i) => (
              <InputOTPSlot
                key={i}
                index={i}
                className="h-13 w-11 text-lg font-semibold first:rounded-l-xl last:rounded-r-xl"
              />
            ))}
          </InputOTPGroup>
          <span
            aria-hidden="true"
            className="px-1.5 text-lg font-semibold text-muted-foreground/50"
          >
            –
          </span>
          <InputOTPGroup>
            {[3, 4, 5].map((i) => (
              <InputOTPSlot
                key={i}
                index={i}
                className="h-13 w-11 text-lg font-semibold first:rounded-l-xl last:rounded-r-xl"
              />
            ))}
          </InputOTPGroup>
        </InputOTP>
        <AnimatePresence>
          {verifying && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Loader2 className="h-3 w-3 animate-spin" /> Verifying…
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {backLabel}
        </button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={sending || cooldown > 0}
          onClick={handleResend}
          className="gap-1.5"
        >
          <RotateCw
            className={sending ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}
          />
          {cooldown > 0 && !sending ? `Resend in ${cooldown}s` : "Resend code"}
        </Button>
      </div>

      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        {isGmailAddress(email) ? (
          <>
            Gmail often holds codes from new senders in{" "}
            <span className="font-medium text-foreground">Spam</span> — check
            there and mark it &quot;Not spam&quot; so future codes land in your
            inbox.
          </>
        ) : (
          <>Didn&apos;t get the email? Check your spam folder, then try resending.</>
        )}
      </p>
    </div>
  )
}

/* ── MAIN COMPONENT ────────────────────────────────────────────────────────── */

const stepVariants: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir >= 0 ? 36 : -36 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir >= 0 ? -36 : 36 }),
}

const CODE_TITLES: Record<CodeIntent, string> = {
  login: "Check your inbox",
  "pw-login": "Verify it's you",
  "pw-register": "Verify your email",
  google: "Verify your Google sign-in",
  "pw-reset": "Check your inbox",
}

export function LoginView() {
  const token = useAppStore((s) => s.token)
  const setAuth = useAppStore((s) => s.setAuth)
  const go = useAppStore((s) => s.go)
  const reduced = usePrefersReducedMotion()

  // top-level tab (email-code vs password). Password is the DEFAULT: it works
  // without any email-sending dependency (the OTP tab needs a working mail
  // chain, which can be flaky right after a fresh deploy) and it serves both
  // returning users and new sign-ups via the "Create an account" toggle.
  const [tab, setTab] = useState<AuthTab>("password")

  // journey stage + which flow the entered code belongs to
  const [stage, setStage] = useState<Stage>("form")
  const [codeIntent, setCodeIntent] = useState<CodeIntent>("login")
  const [dir, setDir] = useState(1)

  // shared identity fields
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")

  // password tab (login + signup)
  const [pwMode, setPwMode] = useState<"Login" | "Sign Up">("Login")
  const [password, setPassword] = useState("")
  const [showPw, setShowPw] = useState(false)
  const [capsOn, setCapsOn] = useState(false)
  const [loading, setLoading] = useState(false)

  // signup step 1 (about you) — carried through to the register call so a
  // resend re-uses the same answers
  const [signupAge, setSignupAge] = useState("")
  const [signupGender, setSignupGender] = useState("")

  // code step
  const [otpCode, setOtpCode] = useState("")
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const lastTriedRef = useRef("") // guards the auto-submit/auto-advance effect

  // forgot-password step 3
  const [newPw, setNewPw] = useState("")
  const [newPw2, setNewPw2] = useState("")
  const [showNewPw, setShowNewPw] = useState(false)
  const [resetting, setResetting] = useState(false)

  // Google sign-in — "checking" until the deployment probe resolves, then
  // either the REAL Google button ("gis") or the manual-email dialog
  // ("fallback") when no client ID is configured.
  const [googleMode, setGoogleMode] = useState<GoogleButtonMode>("checking")
  const [googleExchanging, setGoogleExchanging] = useState(false)
  const googleCredentialRef = useRef("")
  const [googleOpen, setGoogleOpen] = useState(false)
  const [googleEmail, setGoogleEmail] = useState("")
  const [googleBusy, setGoogleBusy] = useState(false)

  // If the user is already logged in, redirect home — kept in an effect
  // (never call `go` during render).
  useEffect(() => {
    if (token) go("home")
  }, [token, go])

  // ── step transitions ────────────────────────────────────────────────────

  /** Move to the code step for a given flow (clears any stale code). */
  function beginCodeStep(intent: CodeIntent, message?: string) {
    setCodeIntent(intent)
    setOtpCode("")
    lastTriedRef.current = ""
    setDir(1)
    setStage("code")
    if (message) toast.success(message)
  }

  // ── email-code tab ──────────────────────────────────────────────────────

  async function sendCode(): Promise<boolean> {
    if (!EMAIL_RE.test(email.trim())) {
      toast.error("Please enter a valid email address.")
      return false
    }
    setSending(true)
    try {
      const data = await api.otpRequest(email.trim(), name.trim() || undefined)
      beginCodeStep("login")
      toast.success(data.message)
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the code.")
      return false
    } finally {
      setSending(false)
    }
  }

  async function handleSubmitEmailStep(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    sendCode()
  }

  // ── code verification (all intents) ─────────────────────────────────────

  async function verify(codeValue: string) {
    setVerifying(true)
    try {
      const addr = email.trim()
      const data =
        codeIntent === "login"
          ? await api.otpVerify(addr, codeValue)
          : codeIntent === "pw-login"
            ? await api.loginVerify(addr, codeValue)
            : codeIntent === "pw-register"
              ? await api.registerVerify(addr, codeValue)
              : await api.googleVerify(addr, codeValue)
      setAuth(data.token, data.user)
      toast.success(data.message ?? "Logged in!")
      go("home")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed.")
      // Clear for a clean retry.
      setOtpCode("")
    } finally {
      setVerifying(false)
    }
  }

  // Auto-submit the moment the 6th digit lands.
  useEffect(() => {
    if (stage !== "code") return
    if (otpCode.length === 6 && !verifying && otpCode !== lastTriedRef.current) {
      lastTriedRef.current = otpCode
      verify(otpCode)
    }
  }, [otpCode, stage, verifying])

  // ── password tab: LOGIN (email + password → emailed code) ──────────────

  async function handlePasswordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) {
      toast.error("Please enter a valid email address.")
      return
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters long.")
      return
    }

    setLoading(true)
    try {
      // Password accepted → emailed code confirms it's really you.
      const data = await api.login(email.trim(), password)
      if (data.token && data.user) {
        // Admin accounts are the password-only trust root.
        setAuth(data.token, data.user)
        toast.success(data.message ?? "Welcome back!")
        go("home")
        return
      }
      beginCodeStep("pw-login", data.message)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Something went wrong. Please try again."
      )
    } finally {
      setLoading(false)
    }
  }

  // ── signup (multi-step): about-you → credentials → emailed code ────────

  /** Signup step 1 → 2: validate the about-you answers and advance. */
  function handleAboutYouSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      toast.error("Please enter your full name.")
      return
    }
    const a = signupAge.trim()
    if (a === "") {
      toast.error("Please enter your age.")
      return
    }
    const n = Number(a)
    if (!Number.isInteger(n) || n < 1 || n > 120) {
      toast.error("Please enter a valid age between 1 and 120.")
      return
    }
    if (!signupGender) {
      toast.error("Please select your gender.")
      return
    }
    setDir(1)
    setStage("signup-credentials")
  }

  /** Signup step 2 → 3: register + send the emailed verification code. */
  async function handleSignupSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) {
      toast.error("Please enter a valid email address.")
      return
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters long.")
      return
    }

    setLoading(true)
    try {
      // Account is created ONLY after the emailed code is confirmed.
      const data = await api.register(
        name.trim(),
        email.trim(),
        password,
        signupAge.trim(),
        signupGender
      )
      beginCodeStep("pw-register", data.message)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Something went wrong. Please try again."
      )
    } finally {
      setLoading(false)
    }
  }

  // ── forgot password ─────────────────────────────────────────────────────

  function startReset() {
    setDir(1)
    setStage("reset-email")
  }

  async function handleResetEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) {
      toast.error("Please enter a valid email address.")
      return
    }
    setSending(true)
    try {
      const data = await api.passwordForgot(email.trim())
      setCodeIntent("pw-reset")
      setOtpCode("")
      lastTriedRef.current = ""
      setDir(1)
      setStage("reset-code")
      toast.success(data.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the code.")
    } finally {
      setSending(false)
    }
  }

  // Reset flow: the code isn't verified on entry — it is submitted together
  // with the new password in ONE request. Six digits → advance to the
  // new-password step.
  useEffect(() => {
    if (stage !== "reset-code") return
    if (otpCode.length === 6 && otpCode !== lastTriedRef.current) {
      lastTriedRef.current = otpCode
      setDir(1)
      setStage("reset-newpw")
    }
  }, [otpCode, stage])

  async function handleResetSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (newPw.length < 8) {
      toast.error("The new password must be at least 8 characters.")
      return
    }
    if (newPw !== newPw2) {
      toast.error("The passwords don't match.")
      return
    }
    setResetting(true)
    try {
      const data = await api.passwordReset(email.trim(), otpCode, newPw)
      setAuth(data.token, data.user)
      toast.success(data.message ?? "Password updated!")
      go("home")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset the password.")
      // A bad/expired code means re-entry; bounce back to the code step.
      setOtpCode("")
      lastTriedRef.current = ""
      setDir(-1)
      setStage("reset-code")
    } finally {
      setResetting(false)
    }
  }

  // ── resend (re-runs step 1 for the active intent) ───────────────────────

  async function resendCode(): Promise<boolean> {
    if (codeIntent === "login") {
      return sendCode()
    }
    setSending(true)
    try {
      if (codeIntent === "pw-login") {
        const data = await api.login(email.trim(), password)
        if (!data.requiresOtp) throw new Error("Please start again.")
        toast.success(data.message ?? "New code sent.")
      } else if (codeIntent === "pw-register") {
        const data = await api.register(
          name.trim(),
          email.trim(),
          password,
          signupAge.trim(),
          signupGender
        )
        toast.success(data.message ?? "New code sent.")
      } else if (codeIntent === "google") {
        // Prefer the still-valid Google ID token: the resent code keeps the
        // verified name/photo riding along. Past Google's ~1h token lifetime
        // (or on any hiccup) the address is already known, so fall back to
        // the email-only path.
        const cred = googleCredentialRef.current
        try {
          if (!cred) throw new Error("no credential")
          const data = await api.googleCredential(cred)
          toast.success(data.message ?? "New code sent.")
        } catch {
          const data = await api.googleStart(email.trim())
          toast.success(data.message ?? "New code sent.")
        }
      } else {
        const data = await api.passwordForgot(email.trim())
        toast.success(data.message ?? "New code sent.")
      }
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resend the code.")
      return false
    } finally {
      setSending(false)
    }
  }

  // ── Google sign-in ──────────────────────────────────────────────────────

  /**
   * REAL Google flow: the user picked an account in Google's own picker;
   * the signed ID token is verified server-side (signature + audience),
   * then the emailed code finishes the sign-in as with every other path.
   */
  async function handleGoogleCredential(credential: string) {
    googleCredentialRef.current = credential
    setGoogleExchanging(true)
    try {
      const data = await api.googleCredential(credential)
      setEmail(data.email)
      beginCodeStep("google", data.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google sign-in failed.")
    } finally {
      setGoogleExchanging(false)
    }
  }

  // Fallback (no client ID configured): Google-styled dialog collects the
  // address manually, then the same emailed code finishes the sign-in.
  async function handleGoogleNext(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!EMAIL_RE.test(googleEmail.trim())) {
      toast.error("Please enter a valid Google account email.")
      return
    }
    setGoogleBusy(true)
    try {
      const data = await api.googleStart(googleEmail.trim())
      setEmail(googleEmail.trim())
      setGoogleOpen(false)
      beginCodeStep("google", data.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start Google sign-in.")
    } finally {
      setGoogleBusy(false)
    }
  }

  // ── headings ────────────────────────────────────────────────────────────

  const isPasswordSignUp = pwMode === "Sign Up"
  const strength = pwScore(newPw || password)

  const heading =
    stage === "code"
      ? CODE_TITLES[codeIntent]
      : stage === "signup-credentials"
        ? "Set up your login"
        : stage === "reset-email"
          ? "Reset your password"
          : stage === "reset-code"
            ? "Check your inbox"
            : stage === "reset-newpw"
              ? "Choose a new password"
              : tab === "otp"
                ? "Welcome to SymptoRoute"
                : isPasswordSignUp
                  ? "Tell us about you"
                  : "Welcome back"

  const subheading =
    stage === "code"
      ? codeIntent === "login"
        ? "We emailed a 6-digit code to verify it's you."
        : codeIntent === "pw-login"
          ? "Password accepted — enter the code we emailed to finish signing in."
          : codeIntent === "pw-register"
            ? "Enter the code we emailed to create your account."
            : "We sent a code to your Google address."
      : stage === "signup-credentials"
        ? "Choose the email and password you'll sign in with — then verify by email code."
        : stage === "reset-email"
          ? "Enter your account email — we'll send a reset code."
          : stage === "reset-code"
            ? "We emailed a 6-digit reset code."
            : stage === "reset-newpw"
              ? "Enter the new password below — it activates together with your code."
              : tab === "otp"
                ? "We'll email you a one-time code — no password needed."
                : isPasswordSignUp
                  ? "First, the basics — it takes 3 quick steps to create your account."
                  : "Log in with your email and password, then confirm with an emailed code."

  // ── render ──────────────────────────────────────────────────────────────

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
            beside it (xl+) and across the footer — nothing overlaps ────── */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-5 sm:px-6">
        {/* compact headline — md up to xl */}
        <motion.div
          {...fadeUp(reduced, 0.15)}
          className="mb-6 hidden max-w-md text-center md:block xl:hidden"
        >
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Your symptoms, <span className="text-primary">routed</span> to the right
            doctor.
          </h1>
        </motion.div>

        <div className="grid w-full max-w-6xl items-center gap-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)_minmax(0,1fr)]">
          {/* left — headline + intro (xl+) */}
          <motion.div {...fadeUp(reduced, 0.2)} className="hidden xl:block">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-foreground">
              Your symptoms, <span className="text-primary">routed</span> to the
              right doctor.
            </h1>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground xl:text-base">
              SymptoRoute listens to how you feel, narrows down the speciality,
              and puts you in front of a verified doctor in minutes, not days.
            </p>
          </motion.div>

          {/* center — the auth card */}
          <div className="mx-auto w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-7">
            {/* header */}
            <div className="text-center">
              <AnimatePresence mode="wait">
                <motion.div
                  key={heading}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                >
                  <h2 className="text-2xl font-bold tracking-tight text-foreground">
                    {heading}
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground">{subheading}</p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* tab switcher (first step only) */}
            <div className="mt-6">
              <AnimatePresence initial={false}>
                {stage === "form" && (
                  <motion.div
                    key="tabs"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.22 }}
                    className="overflow-hidden"
                  >
                    <TabSwitch
                      tab={tab}
                      onChange={(t) => {
                        setTab(t)
                        setPassword("")
                        setShowPw(false)
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* panels */}
            <div className="mt-5">
              <AnimatePresence mode="wait">
                {stage === "form" ? (
                  <motion.div
                    key="panel-first"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                  >
                    {tab === "otp" ? (
                      /* ── email-code tab: email form ── */
                      <form onSubmit={handleSubmitEmailStep} noValidate className="grid gap-4">
                        <div className="grid gap-2">
                          <Label htmlFor="otp-name">
                            Full name{" "}
                            <span className="font-normal text-muted-foreground">
                              (new accounts only)
                            </span>
                          </Label>
                          <IconInput
                            id="otp-name"
                            icon={<User className="h-4 w-4" />}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Your name"
                            autoComplete="name"
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label htmlFor="otp-email">Email</Label>
                          <IconInput
                            id="otp-email"
                            type="email"
                            icon={<Mail className="h-4 w-4" />}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            autoComplete="email"
                            required
                          />
                        </div>
                        <ShineButton type="submit" disabled={sending}>
                          {sending ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" /> Sending
                              code…
                            </>
                          ) : (
                            <>
                              Send login code
                              <Mail className="h-4 w-4 opacity-80" />
                            </>
                          )}
                        </ShineButton>
                        <p className="text-center text-xs text-muted-foreground">
                          New here? The code creates your account — no password
                          needed.
                        </p>
                      </form>
                    ) : isPasswordSignUp ? (
                      /* ── signup step 1 of 3: about you (name, age, gender) ── */
                      <form
                        onSubmit={handleAboutYouSubmit}
                        noValidate
                        className="grid gap-4"
                      >
                        <SignupSteps current={1} />

                        <div className="grid gap-2">
                          <Label htmlFor="signup-name">Full name</Label>
                          <IconInput
                            id="signup-name"
                            icon={<User className="h-4 w-4" />}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Your name"
                            autoComplete="name"
                            required
                          />
                        </div>

                        <div className="grid gap-2">
                          <Label htmlFor="signup-age">Age</Label>
                          <IconInput
                            id="signup-age"
                            type="number"
                            min={1}
                            max={120}
                            inputMode="numeric"
                            icon={<Cake className="h-4 w-4" />}
                            value={signupAge}
                            onChange={(e) => setSignupAge(e.target.value)}
                            placeholder="Your age"
                            required
                          />
                        </div>

                        <div className="grid gap-2">
                          <span className="flex items-center gap-2 text-sm leading-none font-medium select-none">
                            Gender
                          </span>
                          <GenderPicker
                            value={signupGender}
                            onChange={setSignupGender}
                          />
                        </div>

                        <ShineButton type="submit">
                          Continue
                          <ArrowLeft className="h-4 w-4 rotate-180 opacity-80" />
                        </ShineButton>

                        <p className="text-center text-xs text-muted-foreground">
                          Step 1 of 3 — next: your email and password.
                        </p>
                      </form>
                    ) : (
                      /* ── password tab: login form ── */
                      <form onSubmit={handlePasswordSubmit} noValidate className="grid gap-4">
                        <div className="grid gap-2">
                          <Label htmlFor="login-email">Email</Label>
                          <IconInput
                            id="login-email"
                            type="email"
                            icon={<Mail className="h-4 w-4" />}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            autoComplete="email"
                          />
                        </div>

                        <div className="grid gap-2">
                          <Label htmlFor="login-password">Password</Label>
                          <IconInput
                            id="login-password"
                            type={showPw ? "text" : "password"}
                            icon={<Lock className="h-4 w-4" />}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            onKeyUp={(e) =>
                              setCapsOn(e.getModifierState?.("CapsLock") ?? false)
                            }
                            onBlur={() => setCapsOn(false)}
                            placeholder="At least 8 characters"
                            minLength={8}
                            autoComplete="current-password"
                            trailing={
                              <button
                                type="button"
                                onClick={() => setShowPw((v) => !v)}
                                aria-label={showPw ? "Hide password" : "Show password"}
                                className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                              >
                                {showPw ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            }
                          />
                          {/* caps lock hint */}
                          <AnimatePresence>
                            {capsOn && (
                              <motion.p
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="overflow-hidden text-xs font-medium text-amber-500"
                              >
                                Caps Lock is on
                              </motion.p>
                            )}
                          </AnimatePresence>
                        </div>

                        <ShineButton type="submit" disabled={loading}>
                          {loading ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              Checking password…
                            </>
                          ) : (
                            <>
                              Log in
                              <ArrowLeft className="h-4 w-4 rotate-180 opacity-80" />
                            </>
                          )}
                        </ShineButton>
                      </form>
                    )}

                    {/* divider + Google (first step only) — the REAL
                        Google button (account picker) when a client ID is
                        configured, the manual dialog otherwise */}
                    <div className="mt-6">
                      <div className="relative">
                        <div className="absolute inset-0 flex items-center">
                          <span className="w-full border-t border-border" />
                        </div>
                        <div className="relative flex justify-center text-xs uppercase">
                          <span className="bg-card px-2 text-muted-foreground">
                            or
                          </span>
                        </div>
                      </div>
                      {googleExchanging ? (
                        <div
                          aria-live="polite"
                          className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-input bg-card text-sm text-muted-foreground"
                        >
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Finishing Google sign-in…
                        </div>
                      ) : (
                        <GoogleSignInButton
                          className="mt-4"
                          onCredential={handleGoogleCredential}
                          onFallbackClick={() => {
                            setGoogleEmail("")
                            setGoogleOpen(true)
                          }}
                          onModeChange={setGoogleMode}
                        />
                      )}
                    </div>

                    {/* password-tab footer links */}
                    {tab === "password" && (
                      <div className="mt-5 grid gap-2 text-center text-sm text-muted-foreground">
                        {isPasswordSignUp ? (
                          <p>
                            Already have an account?{" "}
                            <button
                              type="button"
                              onClick={() => {
                                setPwMode("Login")
                                setPassword("")
                                setShowPw(false)
                              }}
                              className="font-medium text-primary underline-offset-4 hover:underline"
                            >
                              Log in
                            </button>
                          </p>
                        ) : (
                          <>
                            <p>
                              New to SymptoRoute?{" "}
                              <button
                                type="button"
                                onClick={() => {
                                  setPwMode("Sign Up")
                                  setPassword("")
                                }}
                                className="font-medium text-primary underline-offset-4 hover:underline"
                              >
                                Create an account
                              </button>
                            </p>
                            <p>
                              Forgot your password?{" "}
                              <button
                                type="button"
                                onClick={startReset}
                                className="font-medium text-primary underline-offset-4 hover:underline"
                              >
                                Reset it with an email code
                              </button>
                            </p>
                          </>
                        )}
                      </div>
                    )}
                    <p className="mt-3 inline-flex w-full items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
                      <ShieldCheck className="h-3 w-3 text-primary" />
                      Every sign-in is verified by an emailed code — no exceptions.
                    </p>
                  </motion.div>
                ) : stage === "signup-credentials" ? (
                  /* ── signup step 2 of 3: email + password ── */
                  <motion.form
                    key="panel-signup-cred"
                    custom={dir}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.26, ease: "easeOut" }}
                    onSubmit={handleSignupSubmit}
                    noValidate
                    className="grid gap-4"
                  >
                    <SignupSteps current={2} />

                    <div className="grid gap-2">
                      <Label htmlFor="signup-email">Email</Label>
                      <IconInput
                        id="signup-email"
                        type="email"
                        icon={<Mail className="h-4 w-4" />}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                        required
                      />
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="signup-password">Password</Label>
                      <IconInput
                        id="signup-password"
                        type={showPw ? "text" : "password"}
                        icon={<Lock className="h-4 w-4" />}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyUp={(e) =>
                          setCapsOn(e.getModifierState?.("CapsLock") ?? false)
                        }
                        onBlur={() => setCapsOn(false)}
                        placeholder="At least 8 characters"
                        minLength={8}
                        autoComplete="new-password"
                        trailing={
                          <button
                            type="button"
                            onClick={() => setShowPw((v) => !v)}
                            aria-label={showPw ? "Hide password" : "Show password"}
                            className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          >
                            {showPw ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        }
                      />
                      {/* caps lock hint */}
                      <AnimatePresence>
                        {capsOn && (
                          <motion.p
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden text-xs font-medium text-amber-500"
                          >
                            Caps Lock is on
                          </motion.p>
                        )}
                      </AnimatePresence>
                      {/* strength meter */}
                      <AnimatePresence>
                        {password.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="flex items-center gap-2.5 pt-1">
                              <div className="flex flex-1 gap-1.5">
                                {[1, 2, 3, 4].map((i) => (
                                  <span
                                    key={i}
                                    className={cn(
                                      "h-1.5 flex-1 rounded-full transition-colors duration-300",
                                      i <= strength
                                        ? PW_COLORS[strength]
                                        : "bg-muted"
                                    )}
                                  />
                                ))}
                              </div>
                              <span className="w-12 text-right text-xs font-medium text-muted-foreground">
                                {PW_LABELS[strength]}
                              </span>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <ShineButton type="submit" disabled={loading}>
                      {loading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Sending code…
                        </>
                      ) : (
                        <>
                          Create account
                          <Sparkles className="h-4 w-4 opacity-80" />
                        </>
                      )}
                    </ShineButton>

                    <p className="text-center text-sm text-muted-foreground">
                      <button
                        type="button"
                        onClick={() => {
                          setDir(-1)
                          setStage("form")
                          setTab("password")
                          setPwMode("Sign Up")
                        }}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to your details
                      </button>
                    </p>
                  </motion.form>
                ) : stage === "code" ? (
                  /* ── shared code step (login / pw-login / pw-register / google) ── */
                  <motion.div
                    key="panel-code"
                    custom={dir}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.26, ease: "easeOut" }}
                  >
                    {codeIntent === "pw-register" && (
                      <div className="mb-5">
                        <SignupSteps current={3} />
                      </div>
                    )}
                    <CodeStep
                      email={email}
                      code={otpCode}
                      onCodeChange={setOtpCode}
                      verifying={verifying}
                      sending={sending}
                      onBack={() => {
                        if (codeIntent === "google") {
                          // "Use a different account" — back to wherever the
                          // Google flow started: the official button on the
                          // form (GIS mode) or the manual dialog (fallback).
                          setDir(-1)
                          setStage("form")
                          if (googleMode !== "gis") {
                            setGoogleEmail("")
                            setGoogleOpen(true)
                          }
                        } else if (codeIntent === "pw-register") {
                          // Signup: back to the credentials step, not step 1.
                          setDir(-1)
                          setStage("signup-credentials")
                        } else {
                          setDir(-1)
                          setStage("form")
                        }
                      }}
                      backLabel={
                        codeIntent === "google"
                          ? "Use a different account"
                          : codeIntent === "pw-register"
                            ? "Change email or password"
                            : "Change email"
                      }
                      onResend={resendCode}
                    />
                  </motion.div>
                ) : stage === "reset-email" ? (
                  /* ── forgot password: email form ── */
                  <motion.form
                    key="panel-reset-email"
                    custom={dir}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.26, ease: "easeOut" }}
                    onSubmit={handleResetEmail}
                    noValidate
                    className="grid gap-4"
                  >
                    <div className="grid gap-2">
                      <Label htmlFor="reset-email">Account email</Label>
                      <IconInput
                        id="reset-email"
                        type="email"
                        icon={<Mail className="h-4 w-4" />}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                        required
                      />
                    </div>
                    <ShineButton type="submit" disabled={sending}>
                      {sending ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Sending
                          code…
                        </>
                      ) : (
                        <>
                          Send reset code
                          <Mail className="h-4 w-4 opacity-80" />
                        </>
                      )}
                    </ShineButton>
                    <p className="text-center text-sm text-muted-foreground">
                      Remembered it?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setDir(-1)
                          setStage("form")
                          setTab("password")
                          setPwMode("Login")
                        }}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Back to login
                      </button>
                    </p>
                  </motion.form>
                ) : stage === "reset-code" ? (
                  /* ── forgot password: code entry (submitted with the new password) ── */
                  <motion.div
                    key="panel-reset-code"
                    custom={dir}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.26, ease: "easeOut" }}
                  >
                    <CodeStep
                      email={email}
                      code={otpCode}
                      onCodeChange={setOtpCode}
                      verifying={false}
                      sending={sending}
                      onBack={() => {
                        setDir(-1)
                        setStage("reset-email")
                      }}
                      backLabel="Change email"
                      onResend={resendCode}
                    />
                  </motion.div>
                ) : (
                  /* ── forgot password: new password ── */
                  <motion.form
                    key="panel-reset-newpw"
                    custom={dir}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.26, ease: "easeOut" }}
                    onSubmit={handleResetSubmit}
                    noValidate
                    className="grid gap-4"
                  >
                    <div className="grid gap-2">
                      <Label htmlFor="new-password">New password</Label>
                      <IconInput
                        id="new-password"
                        type={showNewPw ? "text" : "password"}
                        icon={<Lock className="h-4 w-4" />}
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        placeholder="At least 8 characters"
                        minLength={8}
                        autoComplete="new-password"
                        trailing={
                          <button
                            type="button"
                            onClick={() => setShowNewPw((v) => !v)}
                            aria-label={showNewPw ? "Hide password" : "Show password"}
                            className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          >
                            {showNewPw ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        }
                      />
                      {/* strength meter */}
                      <AnimatePresence>
                        {newPw.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="flex items-center gap-2.5 pt-1">
                              <div className="flex flex-1 gap-1.5">
                                {[1, 2, 3, 4].map((i) => (
                                  <span
                                    key={i}
                                    className={cn(
                                      "h-1.5 flex-1 rounded-full transition-colors duration-300",
                                      i <= strength ? PW_COLORS[strength] : "bg-muted"
                                    )}
                                  />
                                ))}
                              </div>
                              <span className="w-12 text-right text-xs font-medium text-muted-foreground">
                                {PW_LABELS[strength]}
                              </span>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="new-password-2">Confirm new password</Label>
                      <IconInput
                        id="new-password-2"
                        type={showNewPw ? "text" : "password"}
                        icon={<Lock className="h-4 w-4" />}
                        value={newPw2}
                        onChange={(e) => setNewPw2(e.target.value)}
                        placeholder="Repeat the password"
                        minLength={8}
                        autoComplete="new-password"
                      />
                      {newPw2.length > 0 && newPw !== newPw2 && (
                        <p className="text-xs font-medium text-amber-500">
                          The passwords don&apos;t match yet.
                        </p>
                      )}
                    </div>

                    <ShineButton type="submit" disabled={resetting}>
                      {resetting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Updating…
                        </>
                      ) : (
                        <>
                          Reset password
                          <KeyRound className="h-4 w-4 opacity-80" />
                        </>
                      )}
                    </ShineButton>

                    <p className="text-center text-sm text-muted-foreground">
                      <button
                        type="button"
                        onClick={() => {
                          setDir(-1)
                          setStage("reset-code")
                        }}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Re-enter the code
                      </button>
                    </p>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>

            <p className="mt-5 border-t border-border pt-4 text-center text-xs text-muted-foreground">
              By continuing you agree to SymptoRoute&apos;s terms.
            </p>
          </div>

          {/* right — feature list (xl+) */}
          <motion.ul {...fadeUp(reduced, 0.3)} className="hidden gap-8 xl:grid">
            {SIDE_FEATURES.map((f) => (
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
        <div className="mx-auto flex w-full max-w-5xl items-start justify-between gap-6 px-6 pb-4 sm:pb-5">
          <div className="text-center">
            <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              82+
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Verified doctors</p>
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
            <p className="mt-0.5 text-xs text-muted-foreground">AI symptom check</p>
          </div>
        </div>
      </motion.footer>

      {/* ── Google account chooser dialog ────────────────────────────────────
          Styled like Google's own sign-in card (the only place in the app
          where Google's brand palette appears). Collects the Google address,
          then the emailed code finishes the sign-in — no direct entry. */}
      <Dialog open={googleOpen} onOpenChange={setGoogleOpen}>
        <DialogContent
          showCloseButton={false}
          className="gap-0 overflow-hidden rounded-2xl border-none p-0 sm:max-w-[448px]"
        >
          <div className="bg-white px-8 pb-7 pt-8 text-[#202124]">
            <DialogTitle className="sr-only">Sign in with Google</DialogTitle>
            <DialogDescription className="sr-only">
              Enter your Google account email to receive a SymptoRoute verification code.
            </DialogDescription>
            <div className="mb-1 flex justify-start">
              <GoogleG className="h-9 w-9" />
            </div>
            <h2 className="text-[26px] leading-tight font-normal text-[#202124]">
              Sign in
            </h2>
            <p className="mt-1 text-[15px] text-[#202124]">
              to continue to{" "}
              <span className="font-medium">SymptoRoute</span>
            </p>

            <form onSubmit={handleGoogleNext} noValidate className="mt-7">
              <label
                htmlFor="google-email"
                className="block text-xs font-medium text-[#5f6368]"
              >
                Email
              </label>
              <input
                id="google-email"
                type="email"
                value={googleEmail}
                onChange={(e) => setGoogleEmail(e.target.value)}
                placeholder="your Google address"
                autoComplete="email"
                autoFocus
                className="mt-1 h-12 w-full rounded-lg border border-[#dadce0] bg-white px-3 text-[16px] text-[#202124] outline-none transition-colors placeholder:text-[#80868b] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8]"
              />
              <p className="mt-2 text-xs text-[#5f6368]">
                You&apos;ll receive a verification code by email to finish signing
                in.
              </p>

              <div className="mt-7 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setGoogleOpen(false)}
                  className="rounded-full px-5 py-2.5 text-sm font-medium text-[#1a73e8] transition-colors hover:bg-[#f1f3f4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={googleBusy}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1a73e8] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1b66c9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60"
                >
                  {googleBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Next
                </button>
              </div>
            </form>

            <p className="mt-8 text-center text-xs text-[#5f6368]">
              Use your Google Account — Gmail or Google Workspace addresses both
              work.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </motion.div>
  )
}
