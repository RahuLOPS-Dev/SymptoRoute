"use client"

/**
 * corrections-review.tsx — shared review UI for the learning-from-corrections
 * loop. Embedded in BOTH the doctor panel and the admin panel (the `role`
 * prop switches auth storage and what actions are available).
 *
 * Server-side powers (enforced by /api/corrections — this UI only mirrors
 * them so reviewers are never shown a button that would 403):
 *   • admins  may approve/reject ANY pending correction
 *   • doctors may approve/reject PATIENT-submitted feedback only
 *     (clinician-filed corrections always require an admin — this is what
 *     stops a compromised doctor account from laundering its own rows)
 *
 * The loop this tab closes:
 *   patient/doctor files correction → pending queue (this tab) → approve
 *   → ACTIVE in the analyze override layer the same second (cache is
 *   invalidated on approval) → that presentation can never be misrouted
 *   again. Approved rows are also the only feedback ever allowed into
 *   periodic retraining (scripts/retrain-validate.sh).
 */

import { useCallback, useEffect, useState } from "react"
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  Loader2,
  Lock,
  NotebookPen,
  RefreshCw,
  X,
} from "lucide-react"
import { formatDistanceToNow, parseISO } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

// The 20 seeded specialities. Server-side source of truth is
// CORRECTABLE_SPECIALITIES in src/lib/corrections.ts — that module imports
// the Prisma client, so the client bundle carries this mirror instead.
const SPECIALITIES = [
  "General physician",
  "Gynecologist",
  "Dermatologists",
  "Gastroenterologist",
  "Cardiologist",
  "Neurologist",
  "Pulmonologist",
  "Endocrinologist",
  "Orthopedist",
  "Rheumatologist",
  "ENT Specialist",
  "Urologist",
  "General Surgeon",
  "Vascular Surgeon",
  "Infectious Disease Specialist",
  "Pediatricians",
  "Oncologist",
  "Ophthalmologist",
  "Psychiatrist",
  "Dentist",
] as const

const SEVERITIES = ["mild", "moderate", "severe"] as const

export type CorrectionRow = {
  id: string
  symptomsText: string
  symptoms: string[]
  predictedDisease: string | null
  predictedSpeciality: string
  correctedDisease: string | null
  correctedSpeciality: string
  correctedSeverity: string
  note: string
  source: string
  status: string
  submittedBy: string
  reviewedBy: string
  createdAt: string
  reviewedAt: string | null
}

type StatusFilter = "pending" | "approved" | "rejected" | "all"

// ── auth-aware fetch (doctor token: sessionStorage · admin: localStorage) ──
async function correctionsFetch<T>(
  role: "doctor" | "admin",
  path: string,
  init?: RequestInit
): Promise<T> {
  const token =
    typeof window !== "undefined"
      ? role === "doctor"
        ? sessionStorage.getItem("doctorToken")
        : localStorage.getItem("adminToken")
      : null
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

// ── small presentational helpers ────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  if (status === "approved")
    return <Badge className="border-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Approved · active</Badge>
  if (status === "rejected")
    return <Badge className="border-0 bg-zinc-500/15 text-zinc-600 dark:text-zinc-400">Rejected</Badge>
  return <Badge className="border-0 bg-amber-500/15 text-amber-600 dark:text-amber-400">Pending review</Badge>
}

function SeverityBadge({ severity }: { severity: string }) {
  if (severity === "severe")
    return <Badge variant="outline" className="border-rose-500/30 text-rose-600 dark:text-rose-400">severe</Badge>
  if (severity === "moderate")
    return <Badge variant="outline" className="border-amber-500/30 text-amber-600 dark:text-amber-400">moderate</Badge>
  return <Badge variant="outline" className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400">mild</Badge>
}

function when(iso: string): string {
  try {
    return formatDistanceToNow(parseISO(iso), { addSuffix: true })
  } catch {
    return ""
  }
}

// ── approve-with-refinement dialog ──────────────────────────────────────────
// Reviewers may correct the proposed answer while approving (a patient said
// "Dermatologists" but the reviewer knows it is Gynecology). The refined row
// is what lands in the override layer.

function ApproveDialog({
  row,
  role,
  onDone,
}: {
  row: CorrectionRow | null
  role: "doctor" | "admin"
  onDone: () => void
}) {
  const [speciality, setSpeciality] = useState("")
  const [disease, setDisease] = useState("")
  const [severity, setSeverity] = useState<string>("moderate")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (row) {
      setSpeciality(row.correctedSpeciality)
      setDisease(row.correctedDisease ?? "")
      setSeverity(row.correctedSeverity)
      setNote(row.note)
    }
  }, [row])

  async function approve() {
    if (!row) return
    if (!SPECIALITIES.includes(speciality as (typeof SPECIALITIES)[number])) {
      toast.error("Pick a valid corrected speciality.")
      return
    }
    setBusy(true)
    try {
      await correctionsFetch(role, `/api/corrections/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "approve",
          correctedSpeciality: speciality,
          correctedDisease: disease.trim() || null,
          correctedSeverity: severity,
          note: note.trim(),
        }),
      })
      toast.success("Approved — this correction is live in the override layer now.")
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Approval failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Approve correction</DialogTitle>
          <DialogDescription>
            The verified answer below becomes active the moment you approve —
            the same presentation will be routed this way from now on. You can
            refine the patient&apos;s proposal before approving.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Patient described</p>
            <p className="mt-1 line-clamp-3 text-sm italic text-foreground">&ldquo;{row?.symptomsText}&rdquo;</p>
          </div>

          <div className="grid gap-2">
            <Label>Corrected speciality *</Label>
            <Select value={speciality} onValueChange={setSpeciality}>
              <SelectTrigger className="w-full" aria-label="Corrected speciality">
                <SelectValue placeholder="Choose the verified speciality" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {SPECIALITIES.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Verified condition (optional)</Label>
              <Input
                value={disease}
                onChange={(e) => setDisease(e.target.value)}
                placeholder="e.g. Migraine"
                maxLength={120}
              />
            </div>
            <div className="grid gap-2">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger className="w-full" aria-label="Severity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <Label>Clinical note (optional)</Label>
            <Textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Shown to patients routed by this correction."
              maxLength={500}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onDone} disabled={busy}>Cancel</Button>
          <Button onClick={approve} disabled={busy} className="gap-2">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            <CheckCircle2 className="h-4 w-4" />
            Approve &amp; activate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── file-a-correction card (clinician strong signal) ───────────────────────

function FileCorrectionCard({ role, onFiled }: { role: "doctor" | "admin"; onFiled: () => void }) {
  const [open, setOpen] = useState(false)
  const [symptomsText, setSymptomsText] = useState("")
  const [predictedSpeciality, setPredictedSpeciality] = useState("")
  const [predictedDisease, setPredictedDisease] = useState("")
  const [correctedSpeciality, setCorrectedSpeciality] = useState("")
  const [correctedDisease, setCorrectedDisease] = useState("")
  const [severity, setSeverity] = useState<string>("moderate")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)

  async function file() {
    if (!symptomsText.trim()) {
      toast.error("Describe the presentation first.")
      return
    }
    if (!SPECIALITIES.includes(correctedSpeciality as (typeof SPECIALITIES)[number])) {
      toast.error("Pick the verified speciality.")
      return
    }
    setBusy(true)
    try {
      const r = await correctionsFetch<{ message: string }>(role, "/api/corrections", {
        method: "POST",
        body: JSON.stringify({
          symptomsText: symptomsText.trim(),
          predictedSpeciality: predictedSpeciality.trim(),
          predictedDisease: predictedDisease.trim() || null,
          correctedSpeciality,
          correctedDisease: correctedDisease.trim() || null,
          correctedSeverity: severity,
          note: note.trim(),
        }),
      })
      toast.success(r.message)
      setSymptomsText("")
      setPredictedSpeciality("")
      setPredictedDisease("")
      setCorrectedSpeciality("")
      setCorrectedDisease("")
      setSeverity("moderate")
      setNote("")
      setOpen(false)
      onFiled()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not file the correction.")
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)} className="gap-2">
        <FilePlus2 className="h-4 w-4" />
        File a correction
      </Button>
    )
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm" aria-label="File a new correction">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground">File a correction</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {role === "admin"
              ? "Admin corrections are approved instantly and go live immediately."
              : "Doctor corrections are queued for admin approval before they take effect."}
          </p>
        </div>
        <Button size="icon" variant="ghost" onClick={() => setOpen(false)} aria-label="Close form">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-4 grid gap-4">
        <div className="grid gap-2">
          <Label>Symptom description *</Label>
          <Textarea
            rows={3}
            value={symptomsText}
            onChange={(e) => setSymptomsText(e.target.value)}
            placeholder="The presentation exactly as a patient would describe it…"
            maxLength={1000}
          />
        </div>

        <fieldset className="rounded-lg border border-dashed border-border p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">
            What the system said (audit trail — optional)
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              value={predictedSpeciality}
              onChange={(e) => setPredictedSpeciality(e.target.value)}
              placeholder="Routed to speciality"
              maxLength={60}
              aria-label="Predicted speciality"
            />
            <Input
              value={predictedDisease}
              onChange={(e) => setPredictedDisease(e.target.value)}
              placeholder="Predicted condition"
              maxLength={120}
              aria-label="Predicted condition"
            />
          </div>
        </fieldset>

        <div className="grid gap-2">
          <Label>Verified speciality *</Label>
          <Select value={correctedSpeciality} onValueChange={setCorrectedSpeciality}>
            <SelectTrigger className="w-full" aria-label="Verified speciality">
              <SelectValue placeholder="Where should this presentation go?" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {SPECIALITIES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label>Verified condition (optional)</Label>
            <Input
              value={correctedDisease}
              onChange={(e) => setCorrectedDisease(e.target.value)}
              placeholder="e.g. Migraine"
              maxLength={120}
            />
          </div>
          <div className="grid gap-2">
            <Label>Severity</Label>
            <Select value={severity} onValueChange={setSeverity}>
              <SelectTrigger className="w-full" aria-label="Severity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SEVERITIES.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-2">
          <Label>Clinical note (optional)</Label>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Shown to patients routed by this correction."
            maxLength={500}
          />
        </div>

        <Button onClick={file} disabled={busy} className="gap-2">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          <ClipboardList className="h-4 w-4" />
          Submit correction
        </Button>
      </div>
    </section>
  )
}

// ── one queued correction ───────────────────────────────────────────────────

function CorrectionCard({
  row,
  role,
  onAct,
}: {
  row: CorrectionRow
  role: "doctor" | "admin"
  onAct: (row: CorrectionRow, action: "approve" | "reject") => void
}) {
  const [busy, setBusy] = useState(false)

  // Server rule: doctors may only review patient-submitted feedback.
  const doctorLocked = role === "doctor" && row.source !== "patient"

  async function reject() {
    setBusy(true)
    try {
      await correctionsFetch(role, `/api/corrections/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "reject" }),
      })
      toast.success("Correction rejected — it will never reach the override layer.")
      onAct(row, "reject")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rejection failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="rounded-xl border border-border bg-card p-4 shadow-sm">
      {/* status / source / time */}
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={row.status} />
        <Badge variant="outline" className="text-muted-foreground">
          {row.source === "patient" ? "patient feedback" : "clinician-filed"}
        </Badge>
        <SeverityBadge severity={row.correctedSeverity} />
        <span className="ml-auto text-xs text-muted-foreground">{when(row.createdAt)}</span>
      </div>

      {/* the presentation */}
      <p className="mt-3 text-sm italic text-foreground">&ldquo;{row.symptomsText}&rdquo;</p>
      {row.symptoms.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {row.symptoms.slice(0, 12).map((s) => (
            <span
              key={s}
              className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
            >
              {s}
            </span>
          ))}
        </div>
      )}

      {/* what the system said → verified answer */}
      <div className="mt-3 grid items-center gap-2 text-sm sm:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-lg border border-border bg-muted/40 p-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">AI originally said</p>
          <p className="mt-0.5 font-medium text-foreground">
            {row.predictedDisease ? `${row.predictedDisease} → ` : ""}
            {row.predictedSpeciality || "—"}
          </p>
        </div>
        <ArrowRight className="mx-auto hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            Verified answer
          </p>
          <p className="mt-0.5 font-medium text-foreground">
            {row.correctedDisease ? `${row.correctedDisease} → ` : ""}
            {row.correctedSpeciality}
          </p>
        </div>
      </div>

      {/* note + audit trail */}
      {row.note && (
        <p className="mt-3 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{row.note}</p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Filed by {row.submittedBy || "unknown"}
        {row.status !== "pending" && row.reviewedBy ? ` · reviewed by ${row.reviewedBy}` : ""}
      </p>

      {/* actions */}
      {row.status === "pending" && (
        <div className="mt-3 flex items-center gap-2">
          {doctorLocked ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Clinician-filed corrections can only be reviewed by an admin.
            </p>
          ) : (
            <>
              <Button size="sm" onClick={() => onAct(row, "approve")} disabled={busy} className="gap-1.5">
                <CheckCircle2 className="h-4 w-4" /> Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={reject}
                disabled={busy}
                className="gap-1.5 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                <X className="h-4 w-4" /> Reject
              </Button>
            </>
          )}
        </div>
      )}
    </article>
  )
}

// ── the tab itself ──────────────────────────────────────────────────────────

export function CorrectionsReviewTab({ role }: { role: "doctor" | "admin" }) {
  const [filter, setFilter] = useState<StatusFilter>("pending")
  const [rows, setRows] = useState<CorrectionRow[]>([])
  const [tally, setTally] = useState<Record<string, number>>({ pending: 0, approved: 0, rejected: 0 })
  const [loading, setLoading] = useState(false)
  const [approving, setApproving] = useState<CorrectionRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await correctionsFetch<{ corrections: CorrectionRow[]; tally: Record<string, number> }>(
        role,
        `/api/corrections?status=${filter}`
      )
      setRows(r.corrections)
      setTally(r.tally)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load the correction queue.")
    } finally {
      setLoading(false)
    }
  }, [role, filter])

  useEffect(() => {
    void load()
  }, [load])

  const chips: { key: StatusFilter; label: string; count: number; tone: string }[] = [
    { key: "pending", label: "Pending", count: tally.pending ?? 0, tone: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
    { key: "approved", label: "Approved", count: tally.approved ?? 0, tone: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
    { key: "rejected", label: "Rejected", count: tally.rejected ?? 0, tone: "border-zinc-500/40 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300" },
    { key: "all", label: "All", count: Object.values(tally).reduce((a, b) => a + b, 0), tone: "border-border bg-muted text-foreground" },
  ]

  return (
    <div className="flex flex-col gap-4">
      {/* intro + actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-foreground">
            <NotebookPen className="h-5 w-5 text-primary" aria-hidden="true" />
            Learning from corrections
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Approved corrections become deterministic overrides in the symptom
            checker — the same mistake cannot recur. Emergency red-flag rules
            always run first and can never be overridden.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <FileCorrectionCard role={role} onFiled={() => void load()} />
          <Button variant="ghost" size="icon" onClick={() => void load()} disabled={loading} aria-label="Refresh corrections">
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* filter chips */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Correction status filter">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={filter === c.key}
            onClick={() => setFilter(c.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              filter === c.key
                ? c.tone
                : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
            )}
          >
            {c.label} · {c.count}
          </button>
        ))}
      </div>

      {/* queue */}
      <div className="prescripto-scroll max-h-[32rem] space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center rounded-xl border border-dashed border-border py-12 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading corrections…
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            {filter === "pending"
              ? "The review queue is empty — no corrections are waiting."
              : `No ${filter === "all" ? "" : filter + " "}corrections yet.`}
          </div>
        ) : (
          rows.map((r) => (
            <CorrectionCard
              key={r.id}
              row={r}
              role={role}
              onAct={(row, action) => {
                if (action === "approve") setApproving(row)
                else void load()
              }}
            />
          ))
        )}
      </div>

      <ApproveDialog
        row={approving}
        role={role}
        onDone={() => {
          setApproving(null)
          void load()
        }}
      />
    </div>
  )
}
