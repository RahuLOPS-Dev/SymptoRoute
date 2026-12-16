"use client"

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { AnimatePresence, motion } from "framer-motion"
import {
  Activity,
  ArrowDown,
  Baby,
  BadgeCheck,
  BookOpenText,
  Brain,
  BrainCircuit,
  CalendarPlus,
  CheckCircle2,
  CloudRain,
  Copy,
  Hand,
  HeartPulse,
  History,
  Info,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageCircleQuestion,
  Phone,
  Pill,
  RotateCcw,
  Salad,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Thermometer,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import type { ChatMessage, PublicDoctor, SymptomAnalysis } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmergencyBanner } from "@/components/prescripto/emergency-banner"
import { cn } from "@/lib/utils"

// Module-level counter for guaranteed-unique chat message ids without
// calling setState during render.
let messageCounter = 0
function nextId(): string {
  messageCounter += 1
  return `msg-${Date.now()}-${messageCounter}`
}

function nowIso(): string {
  return new Date().toISOString()
}

function formatTime(iso?: string): string {
  if (!iso) return ""
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  } catch {
    return ""
  }
}

const INTRO_MESSAGE: ChatMessage = {
  id: "intro",
  role: "ai",
  text:
    "Hi 👋 I'm your symptom assistant. Describe how you're feeling in your own words — for example, \"I have a sharp pain in my chest and I feel breathless\" — and I'll find the right doctor for you. New here? Tap a suggestion below to see how it works.",
}

const MIN_LENGTH = 3
// Mirrors the backend MAX_LEN cap (src/lib/input-safety.ts) — enforcing it
// client-side means the user can never hit the "too long" API error.
const MAX_CHARS = 1000

// The 20 seeded specialities — offered in the "what was it actually?"
// feedback selector so patient corrections always contain an actionable
// answer for the medical reviewers.
const SPECIALITY_OPTIONS = [
  "General physician", "Gynecologist", "Dermatologists", "Gastroenterologist",
  "Cardiologist", "Neurologist", "Pulmonologist", "Endocrinologist",
  "Orthopedist", "Rheumatologist", "ENT Specialist", "Urologist",
  "General Surgeon", "Vascular Surgeon", "Infectious Disease Specialist",
  "Pediatricians", "Oncologist", "Ophthalmologist",
  "Psychiatrist", "Dentist",
]

// Two of the 20 seeded speciality names are plural ("Pediatricians",
// "Dermatologists") — chip labels read better with the singular form.
function singularSpeciality(s: string): string {
  return s === "Pediatricians" ? "Pediatrician" : s === "Dermatologists" ? "Dermatologist" : s
}

// ── v51 interactivity layer ───────────────────────────────────────────
// Tappable one-tap examples shown on a fresh conversation, and reused by
// the "not a medical symptom" follow-ups so the user always has an easy
// next step. Each sends a realistic full sentence through the real
// pipeline — no shortcuts, the safety rules all still apply.
const QUICK_STARTS: { icon: LucideIcon; label: string; text: string }[] = [
  { icon: HeartPulse, label: "Chest pain & breathlessness", text: "I have a sharp pain in my chest and I feel breathless since morning" },
  { icon: Thermometer, label: "Fever & body ache", text: "I have a high fever with body ache and chills since three days" },
  { icon: Baby, label: "Child with high fever", text: "My 2 year old child has a high fever since last night" },
  { icon: Hand, label: "Itchy skin rash", text: "I have an itchy red rash on my arms that keeps spreading" },
  { icon: Brain, label: "Headache & dizziness", text: "I have a throbbing headache with dizziness since yesterday" },
  { icon: CloudRain, label: "Feeling low & anxious", text: "I have been feeling very low and anxious and cannot sleep properly for two weeks" },
]

// Rotating status lines for the typing indicator — makes the (local,
// deterministic) analysis feel alive instead of a frozen spinner.
const TYPING_STATUSES = [
  "Reading your description…",
  "Checking emergency safety rules…",
  "Matching the right specialist…",
  "Finding available doctors…",
]

// Callbacks the follow-up chips need from the parent view.
type FollowUpActions = {
  send: (text: string) => void
  prefill: (text: string) => void
  focus: () => void
}

// ── Patient feedback (learning-from-corrections: capture step) ────────
// A thumbs-down opens a tiny "what was it actually?" form. The submission
// is the WEAK signal — it goes to a review queue and only a doctor/admin
// approval can make it influence routing. This component never changes the
// analysis it lives under; it only records the patient's side of the story.
function FeedbackSection({ analysis, sourceText }: { analysis: SymptomAnalysis; sourceText: string }) {
  const [stage, setStage] = useState<"idle" | "form" | "done">("idle")
  const [sending, setSending] = useState(false)
  const [speciality, setSpeciality] = useState("")
  const [condition, setCondition] = useState("")
  const [note, setNote] = useState("")

  async function submit() {
    if (sending) return
    if (!speciality && !condition.trim() && !note.trim()) {
      toast.error("Please pick the right speciality, or leave a short note.")
      return
    }
    setSending(true)
    try {
      const r = await api.submitSymptomFeedback({
        symptomsText: sourceText,
        symptoms: analysis.extracted_symptoms,
        predictedDisease: analysis.predicted_disease,
        predictedSpeciality: analysis.final_speciality,
        correctedSpeciality: speciality || undefined,
        correctedDisease: condition.trim() || undefined,
        note: note.trim() || undefined,
      })
      toast.success(r.message)
      setStage("done")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit feedback.")
    } finally {
      setSending(false)
    }
  }

  if (stage === "done") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5 text-[11px] leading-relaxed text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Thank you — your feedback was sent to our medical team. If a doctor
          verifies it, this assessment will be corrected for everyone in the
          future.
        </span>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-card/60 p-2.5">
      {stage === "idle" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-medium text-muted-foreground">
            Was this assessment helpful?
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => { setStage("done"); toast.success("Thanks for the feedback!") }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
              aria-label="This assessment was helpful"
            >
              <ThumbsUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setStage("form")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
              aria-label="This assessment was wrong or unhelpful"
            >
              <ThumbsDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] font-semibold text-foreground">
            Sorry about that — what was it actually? <span className="font-normal text-muted-foreground">(a doctor will verify)</span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Select value={speciality} onValueChange={setSpeciality}>
              <SelectTrigger className="h-9 rounded-xl text-xs" aria-label="Correct speciality">
                <SelectValue placeholder="Right speciality…" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {SPECIALITY_OPTIONS.map((s) => (
                  <SelectItem key={s} value={s} className="text-xs">{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              placeholder="Condition (optional) — e.g. dengue"
              className="h-9 rounded-xl text-xs"
              aria-label="Actual condition (optional)"
              maxLength={120}
            />
          </div>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything else the doctor should know (optional)"
            className="min-h-[52px] rounded-xl text-xs"
            aria-label="Feedback note (optional)"
            maxLength={500}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setStage("idle")}
              className="h-8 rounded-lg text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void submit()}
              disabled={sending}
              className="h-8 gap-1.5 rounded-lg bg-violet-600 text-xs text-white hover:bg-violet-700 dark:bg-violet-600 dark:hover:bg-violet-700"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {sending ? "Sending…" : "Send feedback"}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Small presentational helpers ─────────────────────────────────────

function SeverityBadge({ severity }: { severity: string }) {
  const label = severity || "unrated"
  const cls =
    label === "severe"
      ? "bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
      : label === "moderate"
        ? "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
        : label === "mild"
          ? "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
          : "bg-muted text-muted-foreground"
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold capitalize", cls)}>
      {label}
    </span>
  )
}

function DoctorRow({ doctor }: { doctor: PublicDoctor }) {
  const openDoctor = useAppStore((s) => s.openDoctor)
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
      <img
        src={doctor.image}
        alt={`Portrait of ${doctor.name}`}
        className="h-12 w-12 shrink-0 rounded-full object-cover"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h4 className="text-sm font-medium text-foreground">{doctor.name}</h4>
          {doctor.available && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3" /> Available
            </span>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {doctor.speciality} · {doctor.experience} yrs exp
        </p>
        <p className="text-xs text-muted-foreground">
          Appointment fee: <span className="font-semibold text-foreground">₹{doctor.fees}</span>
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        onClick={() => openDoctor(doctor.id)}
        className="shrink-0"
      >
        Book Now
      </Button>
    </div>
  )
}

// Self-care guide for the predicted condition (Kaggle SympScan enrichment,
// CC0). Shows a plain-English description, precautions, diet and exercise
// chips, and — collapsed by default — the medication classes commonly
// discussed for the condition, behind a clear never-self-medicate note.
function CarePlanSection({ plan }: { plan: NonNullable<SymptomAnalysis["care_plan"]> }) {
  const groups: { icon: typeof ShieldCheck; label: string; items: string[] }[] = [
    { icon: ShieldCheck, label: "Precautions", items: plan.precautions },
    { icon: Salad, label: "Diet tips", items: plan.diet },
    { icon: Activity, label: "Exercises", items: plan.workouts },
  ].filter((g) => g.items.length > 0)

  return (
    <div className="rounded-xl border border-violet-200/70 bg-card p-3 dark:border-violet-500/20">
      <div className="flex items-center gap-2">
        <BookOpenText className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300" aria-hidden="true" />
        <p className="text-xs font-semibold text-foreground">
          Condition guide — <span className="capitalize text-violet-700 dark:text-violet-300">{plan.disease}</span>
        </p>
      </div>
      {plan.description && (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {plan.description}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.label} className="mt-2.5">
          <p className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <g.icon className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" aria-hidden="true" />
            {g.label}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {g.items.map((item, i) => (
              <span
                key={`${g.label}-${i}`}
                className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      ))}
      {plan.medications.length > 0 && (
        <details className="group mt-2.5 rounded-lg bg-muted/50 p-2">
          <summary className="cursor-pointer list-none text-[11px] font-semibold text-muted-foreground transition-colors group-open:text-foreground">
            <Pill className="mr-1 inline h-3.5 w-3.5 align-text-bottom" aria-hidden="true" />
            Medication classes commonly discussed for this condition
            <span className="ml-1 text-[10px] font-normal text-muted-foreground/70">(tap to open)</span>
          </summary>
          <p className="mt-1.5 rounded-md bg-amber-50 p-1.5 text-[10px] font-medium leading-snug text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            ⚠️ For reference only — never buy or take these without a doctor&apos;s
            prescription. Self-medicating can be dangerous.
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {plan.medications.map((med, i) => (
              <span
                key={`med-${i}`}
                className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground"
              >
                {med}
              </span>
            ))}
          </div>
        </details>
      )}
      <p className="mt-2 text-[10px] text-muted-foreground/80">
        General self-care information — not a treatment plan. Your doctor&apos;s
        advice always comes first.
      </p>
    </div>
  )
}

// Whitelisted tap-to-call numbers inside advisory text: Indian short
// emergency codes, the Tele-MANAS crisis line and freephone (1800-xxx-xxxx
// and the 3+3-digit National Poison Information Centre 1800-116-117)
// patterns. Scoped to a whitelist so ordinary numbers in clinical advice
// (doses, minutes, years) never turn into phone links.
const TEL_LINK_RE =
  /(\b14416\b|\b1800[-\s]\d{3}[-\s]\d{3,4}\b|\b(?:108|112|102|1070|1091|1098)\b)/g
const IS_TEL_LINK = /^(?:14416|1800[-\s]\d{3}[-\s]\d{3,4}|(?:108|112|102|1070|1091|1098))$/

/**
 * AdvisoryText — renders an advisory_note, turning the emergency numbers it
 * mentions into one-tap `tel:` links (Round-4 audit: the crisis advisory
 * carries Tele-MANAS 14416 / KIRAN 1800-599-0019 — they must be tappable,
 * not just prose).
 */
function AdvisoryText({ text, severe }: { text: string; severe?: boolean }) {
  const parts = text.split(TEL_LINK_RE)
  return (
    <p
      className={cn(
        "text-xs leading-relaxed",
        severe
          ? "text-rose-800 dark:text-rose-100"
          : "text-teal-800 dark:text-teal-100"
      )}
    >
      {parts.map((part, i) => {
        if (IS_TEL_LINK.test(part)) {
          const digits = part.replace(/\D/g, "")
          return (
            <a
              key={i}
              href={`tel:${digits}`}
              className={cn(
                "font-bold underline underline-offset-2",
                severe
                  ? "text-rose-900 hover:text-rose-700 dark:text-rose-50 dark:hover:text-white"
                  : "text-teal-900 hover:text-teal-700 dark:text-teal-50 dark:hover:text-white"
              )}
            >
              {part}
            </a>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </p>
  )
}

// ── v51: interactive chips ────────────────────────────────────────────

/** A single tappable suggestion. Renders as a `tel:` link when href is set. */
function SuggestionChip({
  icon: Icon,
  label,
  tone = "default",
  onClick,
  href,
  external,
}: {
  icon: LucideIcon
  label: string
  tone?: "default" | "emergency" | "ghost"
  onClick?: () => void
  href?: string
  external?: boolean
}) {
  const cls = cn(
    "inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.97]",
    tone === "emergency"
      ? "border-rose-600 bg-rose-600 text-white shadow-sm hover:bg-rose-700"
      : tone === "ghost"
        ? "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:bg-accent hover:text-foreground"
        : "border-violet-200 bg-violet-50/70 text-violet-700 hover:border-violet-300 hover:bg-violet-100 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:border-violet-500/50 dark:hover:bg-violet-500/20"
  )
  if (href) {
    return (
      <a
        href={href}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className={cls}
        aria-label={label}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
      </a>
    )
  }
  return (
    <button type="button" onClick={onClick} className={cls} aria-label={label}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </button>
  )
}

/** Small "who's talking" row above every AI message and the typing bubble. */
function AiAvatarRow({ time }: { time?: string }) {
  return (
    <div className="flex items-center gap-1.5 self-start pl-0.5 text-[10px] font-medium text-muted-foreground">
      <span className="grid h-5 w-5 place-items-center rounded-full bg-violet-600 text-white shadow-sm" aria-hidden="true">
        <Sparkles className="h-3 w-3" />
      </span>
      <span>SymptoRoute AI</span>
      {time ? <span className="text-muted-foreground/60">· {time}</span> : null}
    </div>
  )
}

/**
 * FollowUpChips — contextual next steps under the LATEST analysis card.
 * The suggestions adapt to what the pipeline returned:
 *   • severe        → one-tap 108/112 calling + urgent specialist booking
 *   • fallback      → guided "add detail" prompts that prefill the composer
 *   • non-medical   → easy medical examples to re-engage the user
 *   • normal result → book the routed speciality / open the self-care guide
 * Older analysis cards in the history render no chips (keeps the focus on
 * the newest answer and avoids clutter).
 */
function FollowUpChips({
  analysis,
  actions,
  showCarePlan,
}: {
  analysis: SymptomAnalysis
  actions: FollowUpActions
  showCarePlan?: () => void
}) {
  const openSpeciality = useAppStore((s) => s.openSpeciality)
  const spec = singularSpeciality(analysis.final_speciality)

  type Chip = {
    icon: LucideIcon
    label: string
    tone?: "default" | "emergency" | "ghost"
    onClick?: () => void
    href?: string
  }
  const chips: Chip[] = []

  if (analysis.is_medical === false) {
    for (const q of QUICK_STARTS.slice(0, 3)) {
      chips.push({ icon: q.icon, label: q.label, onClick: () => actions.send(q.text) })
    }
    chips.push({ icon: MessageCircleQuestion, label: "Let me describe it myself", tone: "ghost", onClick: actions.focus })
  } else if (analysis.severity === "severe") {
    chips.push({ icon: Phone, label: "Call 108 now — ambulance", tone: "emergency", href: "tel:108" })
    chips.push({ icon: Phone, label: "Call 112 — emergency", tone: "emergency", href: "tel:112" })
    chips.push({ icon: CalendarPlus, label: `Book a ${spec} now`, onClick: () => openSpeciality(analysis.final_speciality) })
    chips.push({ icon: MessageCircleQuestion, label: "Describe another symptom", tone: "ghost", onClick: actions.focus })
  } else if (analysis.fallback_applied) {
    chips.push({ icon: Stethoscope, label: "Where exactly does it hurt?", onClick: () => actions.prefill("It hurts in my ") })
    chips.push({ icon: History, label: "Since when do you have it?", onClick: () => actions.prefill("I have had this since ") })
    chips.push({ icon: MessageCircleQuestion, label: "Add another symptom", tone: "ghost", onClick: actions.focus })
  } else {
    chips.push({ icon: CalendarPlus, label: `Book a ${spec}`, onClick: () => openSpeciality(analysis.final_speciality) })
    if (showCarePlan) {
      chips.push({ icon: Lightbulb, label: "Open the self-care guide", tone: "ghost", onClick: showCarePlan })
    }
    chips.push({ icon: MessageCircleQuestion, label: "Check another symptom", tone: "ghost", onClick: actions.focus })
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.15, ease: "easeOut" }}
      className="flex flex-col gap-1.5"
      role="group"
      aria-label="Suggested next steps"
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        What next?
      </p>
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <SuggestionChip key={c.label} icon={c.icon} label={c.label} tone={c.tone} onClick={c.onClick} href={c.href} />
        ))}
      </div>
    </motion.div>
  )
}

/* ── v73: take-the-summary-to-your-doctor ─────────────────────────── */

/**
 * Plain-text rendering of an analysis, formatted so the patient can paste
 * it into WhatsApp or hand their phone to the doctor they're about to
 * book. Deliberately compact: what was described, what the AI detected,
 * where it routed, and the mandatory "not a diagnosis" disclaimer.
 */
function buildShareText(analysis: SymptomAnalysis, sourceText?: string): string {
  const lines: string[] = []
  lines.push("SymptoRoute AI symptom summary")
  lines.push("")
  if (sourceText && sourceText.trim()) {
    lines.push(`What I described: "${sourceText.trim()}"`)
  }
  if (analysis.extracted_symptoms.length > 0) {
    lines.push(`Symptoms detected: ${analysis.extracted_symptoms.join(", ")}`)
  }
  lines.push(`Suspected condition: ${analysis.predicted_disease || "not determined yet"}`)
  lines.push(`Severity: ${analysis.severity ? analysis.severity[0].toUpperCase() + analysis.severity.slice(1) : "unrated"}`)
  lines.push(`Routed to: ${analysis.final_speciality}`)
  const src = analysis.routing_source
  if (src === "safety-rule" || src === "correction-override") {
    lines.push("Confidence: matched a clinical safety rule (deterministic)")
  } else if (src === "fallback") {
    lines.push("Confidence: not enough detail — a General Physician should examine first")
  } else {
    lines.push(`Confidence: ${analysis.confidence_score}%`)
  }
  lines.push(`Recommended booking window: within ${analysis.slot_window} day${analysis.slot_window > 1 ? "s" : ""}`)
  lines.push("")
  lines.push(analysis.ai_summary)
  if (analysis.advisory_note) {
    lines.push("")
    lines.push(`Guidance: ${analysis.advisory_note}`)
  }
  lines.push("")
  lines.push("⚠️ AI routing only — NOT a diagnosis. Generated by SymptoRoute (symptoroute.embarko.app).")
  return lines.join("\n")
}

/**
 * ShareSummaryRow — Copy-to-clipboard + one-tap WhatsApp share of the
 * latest medical analysis. Shown only under the newest answer (older
 * cards in the history stay clean). The clipboard write falls back to
 * the deprecated execCommand path when the async Clipboard API is
 * unavailable (insecure contexts).
 */
function ShareSummaryRow({ analysis, sourceText }: { analysis: SymptomAnalysis; sourceText?: string }) {
  const [copied, setCopied] = useState(false)
  const text = useMemo(() => buildShareText(analysis, sourceText), [analysis, sourceText])

  const copy = async () => {
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      // Clipboard API blocked (e.g. insecure context) — textarea fallback.
      try {
        const ta = document.createElement("textarea")
        ta.value = text
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand("copy")
        document.body.removeChild(ta)
      } catch {
        ok = false
      }
    }
    if (ok) {
      setCopied(true)
      toast.success("Summary copied — paste it to your doctor or family.")
      window.setTimeout(() => setCopied(false), 2500)
    } else {
      toast.error("Couldn't copy on this browser — select the summary text manually.")
    }
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.25, ease: "easeOut" }}
      className="flex flex-col gap-1.5"
      role="group"
      aria-label="Share this summary"
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Take this summary to your doctor
      </p>
      <div className="flex flex-wrap gap-2">
        <SuggestionChip
          icon={copied ? CheckCircle2 : Copy}
          label={copied ? "Copied" : "Copy summary"}
          tone="ghost"
          onClick={copy}
        />
        <SuggestionChip
          icon={MessageCircle}
          label="Share on WhatsApp"
          tone="ghost"
          href={waUrl}
          external
        />
      </div>
    </motion.div>
  )
}

function AnalysisCard({
  analysis,
  sourceText,
  isLatest,
  actions,
}: {
  analysis: SymptomAnalysis
  sourceText?: string
  isLatest?: boolean
  actions?: FollowUpActions
}) {
  const confidence = Math.min(Math.max(analysis.confidence_score, 0), 100)
  // How this analysis was routed. New messages carry routing_source from the
  // API; legacy persisted messages (no routing_source) get it inferred:
  // fallback flag → fallback, a medical result with 0% confidence →
  // safety-rule, anything else → model.
  const routingSource = analysis.routing_source
    ?? (analysis.fallback_applied ? "fallback"
      : analysis.confidence_score === 0 && analysis.is_medical ? "safety-rule"
      : "model")

  // Model predictions between 1% and 59% are "moderate" — render the bar in
  // amber instead of emerald. Fallback results are always amber (bar at 0%).
  const moderateConfidence = routingSource === "model" && confidence >= 1 && confidence <= 59
  const confidenceColor =
    routingSource === "fallback" || moderateConfidence ? "bg-amber-500" : "bg-emerald-500"

  // v51: "Open the self-care guide" chip target — scrolls the care plan
  // into view and flashes a violet ring so the user sees where it landed.
  const careRef = useRef<HTMLDivElement | null>(null)
  const careTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [careFlash, setCareFlash] = useState(false)

  useEffect(() => () => {
    if (careTimerRef.current) window.clearTimeout(careTimerRef.current)
  }, [])

  const showCarePlan = () => {
    careRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    setCareFlash(true)
    if (careTimerRef.current) window.clearTimeout(careTimerRef.current)
    careTimerRef.current = window.setTimeout(() => setCareFlash(false), 2200)
  }

  // Non-medical input → render a friendly "not a symptom" card instead of
  // the full analysis grid + doctor list. We deliberately do NOT show a
  // General Physician referral here — a locksmith problem is not a doctor's job.
  if (analysis.is_medical === false) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="w-full rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-foreground dark:border-sky-500/30 dark:bg-sky-500/10 sm:p-5 flex flex-col gap-3"
      >
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300">
            <Info className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold leading-relaxed text-foreground">
              {analysis.non_medical_note || analysis.ai_summary}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Tell me more and I&apos;ll find the right doctor for you.
            </p>
          </div>
        </div>

        {isLatest && actions && <FollowUpChips analysis={analysis} actions={actions} />}

      </motion.div>
    )
  }

  const facts: { label: string; value: string; accent?: boolean }[] = [
    {
      label: "Suspected condition",
      value: analysis.predicted_disease || "Not determined",
    },
    {
      label: "Confidence",
      value:
        routingSource === "safety-rule" ? "Rule match"
        : routingSource === "fallback" ? "Detail needed"
        : `${analysis.confidence_score}%`,
    },
    { label: "Severity", value: analysis.severity || "unrated" },
    {
      label: "Routed to",
      value: analysis.final_speciality,
      accent: true,
    },
    {
      label: "Book within",
      value: `${analysis.slot_window} day${analysis.slot_window > 1 ? "s" : ""}`,
    },
  ]

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="w-full rounded-2xl border border-violet-200 bg-violet-50/50 p-4 text-foreground dark:border-violet-500/30 dark:bg-violet-500/10 sm:p-5 flex flex-col gap-3"
    >
      {/* Headline summary */}
      <p className="text-sm font-semibold leading-relaxed">{analysis.ai_summary}</p>

      {/* v68 context-carry note — this result was produced by re-running the
          analysis on the user's earlier messages plus the new one. */}
      {analysis.merged_context && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <History className="h-3 w-3" aria-hidden="true" />
          This assessment includes your earlier messages in this chat.
        </p>
      )}

      {/* Verified-correction badge — this result comes from a previously
          doctor-approved correction, returned deterministically before the
          statistical model runs (the same mistake cannot recur). */}
      {routingSource === "correction-override" && (
        <div className="flex items-start gap-2.5 rounded-xl border border-teal-300 bg-teal-50/80 p-3 dark:border-teal-500/40 dark:bg-teal-500/10">
          <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-300">
              Learned from a verified correction
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-teal-700/80 dark:text-teal-300/80">
              A doctor previously reviewed a presentation like yours and
              corrected this answer — you are seeing the verified routing, not
              a fresh statistical guess.
            </p>
          </div>
        </div>
      )}

      {/* Safety fallback banner */}
      {analysis.fallback_applied && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/40">
          ⚠️ Safety fallback activated — your description was vague or the model&apos;s
          confidence was below {analysis.confidence_threshold}%, so a General
          Physician will examine you first and refer you to a specialist if
          needed.
        </div>
      )}

      {/* Severe-or-fallback ambulance recommendation.
          When the AI is unsure OR the case looks severe, tell the patient to
          call an ambulance immediately — don't wait for an appointment. */}
      {(analysis.fallback_applied || analysis.severity === "severe") && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          <p className="font-semibold">
            🚑 {analysis.severity === "severe"
              ? "This looks severe — please call an ambulance now, don't wait for an appointment."
              : "The AI was unsure about your case — if you feel this is serious or getting worse, call an ambulance now."}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href="tel:108" className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">
              📞 Ambulance 108
            </a>
            <a href="tel:112" className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">
              📞 Emergency 112
            </a>
            <a href="tel:102" className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-200">
              Hospital ambulance 102
            </a>
          </div>
          <p className="mt-2 text-[11px] text-rose-700 dark:text-rose-200/90">
            If no one picks up, try the next number. The ambulance banner at the top of this page lists every Indian emergency line, including the local Prayagraj hospital.
          </p>
        </div>
      )}

      {/* Rule-specific advisory (Round-4 audit fix): the API has always
          returned an advisory_note with every safety-rule routing (crisis
          hotlines for self-harm, knocked-out-tooth first aid, 108/112 call
          guidance…), but it was never rendered — a mental-health crisis only
          showed the generic ambulance banner. Render it prominently, with
          one-tap tel: links for the emergency numbers it mentions. */}
      {analysis.advisory_note && (
        <div
          className={cn(
            "rounded-xl border p-3",
            analysis.severity === "severe"
              ? "border-rose-300 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-500/10"
              : "border-teal-300 bg-teal-50/70 dark:border-teal-500/40 dark:bg-teal-500/10"
          )}
          role="note"
          aria-label="Safety rule guidance"
        >
          <p
            className={cn(
              "mb-1 flex items-center gap-1.5 text-xs font-semibold",
              analysis.severity === "severe"
                ? "text-rose-800 dark:text-rose-200"
                : "text-teal-800 dark:text-teal-200"
            )}
          >
            <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
            Guidance for this result
          </p>
          <AdvisoryText text={analysis.advisory_note} severe={analysis.severity === "severe"} />
        </div>
      )}

      {/* Facts grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {facts.map((f) => (
          <div
            key={f.label}
            className="rounded-xl border border-border bg-card p-2.5"
          >
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {f.label}
            </p>
            <p
              className={cn(
                "mt-0.5 text-sm font-semibold",
                f.accent ? "text-violet-600 dark:text-violet-300" : "text-primary"
              )}
            >
              {f.label === "Severity" ? <SeverityBadge severity={analysis.severity} /> : f.value}
            </p>
          </div>
        ))}
      </div>

      {/* Confidence display.
          • safety-rule: deterministic clinical match — a percentage would read
            as "the AI has no idea", so show a certainty notice instead. When
            the ML model independently backs the routing (posterior ≥ 40%),
            we say so — the retrained model agreeing with the rule is strong
            evidence for the patient.
          • fallback: too few/vague symptoms for a statistical route — ask for
            more detail instead of showing a misleading 0% bar.
          • model: real speciality posterior (0-100) with the animated bar. */}
      {routingSource === "safety-rule" ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Safety rule match
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-700/80 dark:text-emerald-300/80">
              Matched by a clinical safety rule — routing is deterministic, so
              no confidence percentage applies.
            </p>
            {typeof analysis.model_agreement === "number" && analysis.model_agreement >= 1 && (
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                ML model independently agrees ({analysis.model_agreement}% specialist match)
              </p>
            )}
          </div>
        </div>
      ) : routingSource === "fallback" ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <MessageCircleQuestion
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <div>
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              More detail = better match
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-amber-700/80 dark:text-amber-300/80">
              Your description didn&apos;t include enough specific symptoms for a
              confident specialist match — add one or two more details (where it
              hurts, how it feels, how long) and I&apos;ll reroute you. Meanwhile a
              General Physician can examine you first.
            </p>
          </div>
        </div>
      ) : (
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Confidence score</span>
            <span>{confidence}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="AI confidence score" aria-valuenow={confidence} aria-valuemin={0} aria-valuemax={100}>
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${confidence}%` }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className={cn("h-full rounded-full transition-all", confidenceColor)}
            />
          </div>
        </div>
      )}

      {/* Extracted symptoms chips */}
      {analysis.extracted_symptoms.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {analysis.extracted_symptoms.map((s, i) => (
            <span
              key={`${s}-${i}`}
              className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-700 dark:bg-violet-500/20 dark:text-violet-300"
            >
              {s}
            </span>
          ))}
        </div>
      )}



      {/* Self-care guide for the predicted condition (hidden when none).
          Wrapped for the v51 "Open the self-care guide" chip — scrolls into
          view + violet ring flash. */}
      {analysis.care_plan && (
        <div
          ref={careRef}
          className={cn(
            "rounded-2xl transition-shadow duration-500",
            careFlash && "ring-2 ring-violet-400 dark:ring-violet-500"
          )}
        >
          <CarePlanSection plan={analysis.care_plan} />
        </div>
      )}

      {/* Doctor list */}
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-muted-foreground">
          {analysis.doctors.length} {analysis.final_speciality} available:
        </p>
        {analysis.doctors.length > 0 ? (
          <div className="flex flex-col gap-2">
            {analysis.doctors.map((d) => (
              <DoctorRow key={d.id} doctor={d} />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border bg-card/50 p-3 text-xs text-muted-foreground">
            No doctors listed for this speciality yet — please check back soon.
          </p>
        )}
      </div>

      {/* v51: contextual next steps — only under the newest answer */}
      {isLatest && actions && (
        <FollowUpChips
          analysis={analysis}
          actions={actions}
          showCarePlan={analysis.care_plan ? showCarePlan : undefined}
        />
      )}

      {/* v73: share the summary with the doctor / family — only under the
          newest MEDICAL answer, so history cards stay clean. */}
      {isLatest && analysis.is_medical && (
        <ShareSummaryRow analysis={analysis} sourceText={sourceText} />
      )}

      {/* Patient feedback — capture step of the learning loop */}
      {sourceText && analysis.is_medical && (
        <FeedbackSection analysis={analysis} sourceText={sourceText} />
      )}
    </motion.div>
  )
}

/** Typing indicator with rotating status lines (v51) — the pipeline is
 *  fast, so the bubble narrates its actual stages instead of a frozen
 *  spinner: reading → safety rules → matching → finding doctors. */
function TypingIndicator() {
  const [statusIdx, setStatusIdx] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => {
      setStatusIdx((i) => (i + 1) % TYPING_STATUSES.length)
    }, 1400)
    return () => window.clearInterval(t)
  }, [])

  return (
    <div className="flex flex-col gap-1.5 self-start">
      <AiAvatarRow />
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        className="flex items-center gap-2 self-start rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm text-muted-foreground"
        aria-live="polite"
        aria-label="AI is analysing your symptoms"
      >
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-600 dark:text-violet-300" />
        {/* min-width keeps the bubble steady while the status line changes */}
        <span className="inline-flex min-w-[13rem] italic">
          <AnimatePresence mode="wait">
            <motion.span
              key={statusIdx}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22 }}
            >
              {TYPING_STATUSES[statusIdx]}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="flex gap-1" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              animate={{ opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
              className="h-1 w-1 rounded-full bg-violet-500"
            />
          ))}
        </span>
      </motion.div>
    </div>
  )
}

// ── Main view ────────────────────────────────────────────────────────

export function SymptomCheckerView() {
  // Load persisted chat history from the server when the user is logged in.
  // If not logged in, or while loading, fall back to the intro message.
  const token = useAppStore((s) => s.token)
  const [messages, setMessages] = useState<ChatMessage[]>([INTRO_MESSAGE])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [clearing, setClearing] = useState(false)
  // v51: scroll-to-latest pill visibility + queued-message preview
  const [showJump, setShowJump] = useState(false)
  const [queuedPreview, setQueuedPreview] = useState("")

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  // Ref mirrors so callbacks always read the CURRENT value even when they
  // run from stale closures (setTimeout flush, rapid double-sends…).
  const loadingRef = useRef(false)
  const queuedRef = useRef("")
  // True while the user is parked at the bottom of the conversation — new
  // messages auto-scroll only then, so reading older history is never yanked.
  const atBottomRef = useRef(true)
  // Suppresses the jump pill while a programmatic smooth-scroll is running.
  const suppressPillRef = useRef(false)

  const smoothScrollToEnd = useCallback(() => {
    if (!sentinelRef.current) return
    suppressPillRef.current = true
    sentinelRef.current.scrollIntoView({ behavior: "smooth", block: "end" })
    window.setTimeout(() => { suppressPillRef.current = false }, 800)
  }, [])

  // Auto-scroll to the bottom when messages arrive or while loading — but
  // only when the user is already at the bottom (v51).
  // v78: the FIRST run of this effect is the view's own mount, not a new
  // message — scrolling there fights go()'s scroll-to-top (mobile drawer
  // navigation landed partway down the page: scrollIntoView on the sentinel
  // also scrolls the window to the composer). Skip exactly the mount run;
  // every later messages/loading change (incl. restored chat history for
  // logged-in users, which swaps the intro message array) still auto-scrolls.
  const mountedRef = useRef(false)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    if (atBottomRef.current) smoothScrollToEnd()
  }, [messages, loading, smoothScrollToEnd])

  // Desktop nicety: put the caret in the composer on arrival. Skipped on
  // touch devices so the on-screen keyboard doesn't jump open uninvited.
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [])

  // Load persisted chat history on mount (only when logged in).
  useEffect(() => {
    if (!token || historyLoaded) return
    let active = true
    api
      .listChatMessages()
      .then((msgs) => {
        if (!active || msgs.length === 0) return
        // Replace the intro placeholder with the real persisted history.
        setMessages([...msgs])
      })
      .catch(() => {
        // ignore — fall back to the intro message
      })
      .finally(() => active && setHistoryLoaded(true))
    return () => {
      active = false
    }
  }, [token, historyLoaded])

  const canSend = useMemo(
    () => input.trim().length >= MIN_LENGTH,
    [input]
  )

  const focusComposer = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  // v51: chip prefill — put a sentence starter in the composer with the
  // caret at the end, ready for the user to complete in their own words.
  const prefillInput = useCallback((text: string) => {
    setInput(text)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.setSelectionRange(text.length, text.length)
    })
  }, [])

  /**
   * Sends a message. With an `override` (quick-start chip, follow-up chip,
   * retry) that exact text is used; otherwise the composer's content is sent.
   *
   * v51 responsiveness: the composer is never blocked. If an analysis is
   * already running, the new message is QUEUED and auto-sent the moment the
   * current result lands — the user can keep typing without waiting.
   */
  const handleSend = async (override?: string) => {
    const text = (override ?? input).trim()
    if (text.length < MIN_LENGTH) {
      toast.error("Please describe your symptoms in a few words.")
      return
    }
    if (loadingRef.current) {
      queuedRef.current = text
      setQueuedPreview(text)
      setInput("")
      toast.info("Got it — that will send automatically after this analysis.")
      return
    }

    const userMsg: ChatMessage = { id: nextId(), role: "user", text, createdAt: nowIso() }
    setMessages((prev) => [...prev, userMsg])
    setInput("")
    loadingRef.current = true
    setLoading(true)
    focusComposer()

    // Persist the user message (best-effort, non-blocking; only when logged in)
    if (token) {
      api.saveChatMessage({ role: "user", text }).catch(() => {})
    }

    // v68: the user's earlier messages give the server conversation context —
    // a follow-up like "I have had this since 6 days" extracts nothing on its
    // own, so the server merges the history when the new text alone is
    // insufficient. `messages` here predates the setMessages call above, so
    // it holds exactly the PRIOR user messages. Persisted history counts
    // too — follow-ups work across reloads for logged-in users.
    const history = messages
      .filter((m) => m.role === "user" && m.text)
      .slice(-3)
      .map((m) => m.text as string)

    try {
      const analysis = await api.analyzeSymptoms(text, history)
      const aiMsg: ChatMessage = { id: nextId(), role: "ai", analysis, createdAt: nowIso() }
      setMessages((prev) => [...prev, aiMsg])
      if (token) {
        api.saveChatMessage({ role: "ai", analysis }).catch(() => {})
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not analyse your symptoms right now."
      toast.error(message)
      const aiMsg: ChatMessage = {
        id: nextId(),
        role: "ai",
        text: `⚠️ ${message}`,
        createdAt: nowIso(),
      }
      setMessages((prev) => [...prev, aiMsg])
      if (token) {
        api.saveChatMessage({ role: "ai", text: `⚠️ ${message}` }).catch(() => {})
      }
    } finally {
      loadingRef.current = false
      setLoading(false)
      const queued = queuedRef.current
      if (queued) {
        queuedRef.current = ""
        setQueuedPreview("")
        // Let the current result paint first, then auto-send the queued text.
        window.setTimeout(() => void handleSend(queued), 400)
      }
    }
  }

  const cancelQueued = () => {
    // Return the queued text to the composer — the user changed their mind.
    setInput((prev) => (prev.trim() ? prev : queuedRef.current))
    queuedRef.current = ""
    setQueuedPreview("")
    focusComposer()
  }

  const handleClear = async () => {
    setClearing(true)
    try {
      if (token) await api.clearChat()
      queuedRef.current = ""
      setQueuedPreview("")
      setMessages([INTRO_MESSAGE])
      toast.success("Chat history cleared.")
    } catch {
      toast.error("Could not clear history right now.")
    } finally {
      setClearing(false)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      // While an analysis runs this queues the message instead of blocking.
      if (canSend) void handleSend()
    }
  }

  // v51: track whether the user is reading older history (scrolled up).
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const atBottom = distance < 120
    atBottomRef.current = atBottom
    if (!suppressPillRef.current) setShowJump(!atBottom)
  }

  const jumpToBottom = () => {
    atBottomRef.current = true
    setShowJump(false)
    smoothScrollToEnd()
  }

  const followUpActions: FollowUpActions = {
    send: (t) => void handleSend(t),
    prefill: prefillInput,
    focus: focusComposer,
  }

  const isFreshConversation = messages.length === 1 && messages[0].id === "intro"

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <motion.header
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex flex-col items-center gap-3 text-center"
      >
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-violet-600 text-white shadow-md shadow-violet-600/20">
          <Sparkles className="h-6 w-6" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          AI Symptom Checker
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Tell us how you feel — our AI will route you to the right specialist.
          Don&apos;t rely on AI alone though; if something feels seriously wrong,
          call an ambulance immediately.
        </p>
        {/* History row — logged-in users get the saved-history note + Clear;
            anonymous users get a Clear-chat button too (their conversation is
            client-side only, so it just resets to the intro message). */}
        {messages.length > 1 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <History className="h-3.5 w-3.5" />
              {token
                ? `${messages.length - 1} saved message${messages.length - 1 === 1 ? "" : "s"} · history persists across reloads`
                : `${messages.length - 1} message${messages.length - 1 === 1 ? "" : "s"} in this chat`}
            </span>
            <button
              type="button"
              onClick={handleClear}
              disabled={clearing}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" /> {clearing ? "Clearing…" : token ? "Clear history" : "Clear chat"}
            </button>
          </div>
        )}
        {token && messages.length <= 1 && (
          <p className="text-xs text-muted-foreground">
            <History className="mr-1 inline h-3.5 w-3.5 align-text-bottom" />
            Your conversation will be saved so you can review it later.
          </p>
        )}
      </motion.header>

      {/* ── Emergency banner (Indian numbers) ─────────────────────────── */}
      <EmergencyBanner className="mx-auto w-full max-w-3xl" />

      {/* ── Chat window (v51: relative wrapper hosts the jump pill) ──── */}
      <div className="relative mx-auto w-full max-w-3xl">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="prescripto-scroll flex min-h-[320px] max-h-[55vh] flex-col gap-4 overflow-y-auto rounded-3xl border border-border bg-card p-4 shadow-sm sm:p-6"
          role="log"
          aria-live="polite"
          aria-label="AI symptom checker conversation"
        >
          {(() => {
            // Track the most recent user text so each AI analysis card can
            // attach its feedback to the exact symptom description that
            // produced it (required by /api/symptom/feedback).
            let lastUserText = ""
            const lastIdx = messages.length - 1
            return messages.map((m, i) => {
              const isLast = i === lastIdx
              if (m.role === "user") {
                lastUserText = m.text ?? ""
                return (
                  <Fragment key={m.id}>
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, ease: "easeOut" }}
                      className="self-end max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm"
                    >
                      {m.text}
                    </motion.div>
                    {m.createdAt && (
                      <span
                        className="self-end pr-1 text-[10px] text-muted-foreground/70"
                        title={new Date(m.createdAt).toLocaleString()}
                      >
                        {formatTime(m.createdAt)}
                      </span>
                    )}
                  </Fragment>
                )
              }
              if (m.analysis) {
                return (
                  <Fragment key={m.id}>
                    <AiAvatarRow time={formatTime(m.createdAt)} />
                    <AnalysisCard
                      analysis={m.analysis}
                      sourceText={lastUserText}
                      isLatest={isLast}
                      actions={followUpActions}
                    />
                  </Fragment>
                )
              }
              // Plain AI text (intro message / error bubbles)
              const isError = (m.text ?? "").startsWith("⚠️")
              return (
                <Fragment key={m.id}>
                  <AiAvatarRow time={m.id === "intro" ? undefined : formatTime(m.createdAt)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                    className={cn(
                      "self-start max-w-[85%] rounded-2xl rounded-bl-md px-4 py-2.5 text-sm shadow-sm",
                      isError
                        ? "border border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
                        : "bg-muted text-foreground"
                    )}
                  >
                    {m.text}
                  </motion.div>
                  {isError && isLast && lastUserText && (
                    <div className="self-start">
                      <SuggestionChip
                        icon={RotateCcw}
                        label="Try again"
                        tone="ghost"
                        onClick={() => void handleSend(lastUserText)}
                      />
                    </div>
                  )}
                </Fragment>
              )
            })
          })()}

          {/* v51: one-tap examples on a fresh conversation */}
          {isFreshConversation && !loading && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.1 }}
              className="flex flex-col gap-2 self-start"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tap to try instantly
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Example symptom descriptions">
                {QUICK_STARTS.map((q) => (
                  <SuggestionChip
                    key={q.label}
                    icon={q.icon}
                    label={q.label}
                    onClick={() => void handleSend(q.text)}
                  />
                ))}
              </div>
            </motion.div>
          )}

          {loading && <TypingIndicator />}

          <div ref={sentinelRef} aria-hidden="true" />
        </div>

        {/* v51: jump-to-latest pill — appears when the user scrolls up
            while the conversation keeps growing below them. */}
        <AnimatePresence>
          {showJump && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
              onClick={jumpToBottom}
              className="absolute bottom-4 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-background/95 px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-lg backdrop-blur transition-colors hover:bg-accent"
              aria-label="Scroll to the latest messages"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              Latest messages
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* ── v51: queued-message pill (sends automatically, cancellable) ── */}
      {queuedPreview && (
        <div
          className="mx-auto flex w-full max-w-3xl items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
          role="status"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            Next message ready — sends automatically after this analysis:
            <span className="ml-1 truncate font-medium">{queuedPreview}</span>
          </span>
          <button
            type="button"
            onClick={cancelQueued}
            className="shrink-0 rounded-full border border-amber-300 px-2 py-0.5 font-medium transition-colors hover:bg-amber-100 dark:border-amber-500/40 dark:hover:bg-amber-500/20"
            aria-label="Cancel the queued message"
          >
            Cancel
          </button>
        </div>
      )}

      {/* ── Composer (v51: never blocked, live counter, queueing) ────── */}
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 sm:flex-row sm:items-end">
        <div className="relative flex-1">
          <Textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder='e.g. "I have a sharp pain in my chest and I feel breathless since morning"'
            rows={3}
            maxLength={MAX_CHARS}
            aria-label="Describe your symptoms"
            className="resize-y rounded-2xl pr-16"
          />
          {input.length > MAX_CHARS - 200 && (
            <span
              className={cn(
                "pointer-events-none absolute bottom-2.5 right-3 rounded-full bg-background/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                input.length >= MAX_CHARS ? "text-rose-500" : "text-muted-foreground"
              )}
              aria-hidden="true"
            >
              {input.length}/{MAX_CHARS}
            </span>
          )}
        </div>
        <Button
          type="button"
          onClick={() => void handleSend()}
          disabled={!canSend}
          className="shrink-0 gap-2 rounded-2xl bg-violet-600 text-white hover:bg-violet-700 dark:bg-violet-600 dark:hover:bg-violet-700 sm:px-6"
          aria-label={loading ? (canSend ? "Queue this message" : "AI is analyzing") : "Analyze symptoms"}
        >
          {loading ? (
            canSend ? (
              <>
                <Send className="h-4 w-4" /> Queue message
              </>
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Analyzing…
              </>
            )
          ) : (
            <>
              <Sparkles className="h-4 w-4" /> Analyze Symptoms
            </>
          )}
        </Button>
      </div>

      {/* Helper hints */}
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <BrainCircuit className="h-3.5 w-3.5 text-violet-600 dark:text-violet-300" />
          Powered by SymptoRoute&apos;s hybrid AI routing engine.
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Stethoscope className="h-3.5 w-3.5 text-violet-600 dark:text-violet-300" />
          Press <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium">Enter</kbd> to send,
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium">Shift</kbd>+
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium">Enter</kbd> for newline.
        </span>
      </div>
    </div>
  )
}
