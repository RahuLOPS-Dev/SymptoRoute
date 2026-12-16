"use client"

import { useCallback, useEffect, useState } from "react"
import { motion } from "framer-motion"
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  CircleDollarSign,
  Loader2,
  LogOut,
  NotebookPen,
  RefreshCw,
  Settings,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { toast } from "sonner"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { useAppStore } from "@/store/app-store"
import { CorrectionsReviewTab } from "@/components/prescripto/views/corrections-review"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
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

// ── types local to the admin panel ───────────────────────────────────
type AdminDoctor = {
  id: string
  name: string
  email: string
  speciality: string
  degree: string
  experience: number
  about: string
  fees: number
  address1: string
  address2: string
  image: string
  available: boolean
  approved: boolean
  paused: boolean
  workingHours: string
  statusLabel: string
  statusTone: string
  passwordKind: string
  createdAt: string
}

type AdminAppointment = {
  id: string
  userName: string
  userEmail: string
  doctorName: string
  doctorSpeciality: string
  slotDate: string
  slotTime: string
  amount: number
  cancelled: boolean
  isCompleted: boolean
  createdAt: string
}

type AdminUser = {
  id: string
  name: string
  email: string
  phone: string
  gender: string
  dob: string
  address1: string
  address2: string
  role: string
  createdAt: string
}

type Stats = {
  totals: {
    doctors: number
    patients: number
    appointments: number
    today: number
    active: number
    revenue: number
  }
  specialities: { name: string; count: number }[]
  recent: AdminAppointment[]
}

// ── fetch helpers (admin token from localStorage, mirrors patient app) ──
async function adminFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem("adminToken") : null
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

const STATUS_TONE_CLASS: Record<string, string> = {
  open: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  closed: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  off: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  paused: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  offline: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
  unapproved: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
}

// ───────────────────────────────────────────────────────────────────────
// Login card
// ───────────────────────────────────────────────────────────────────────
function AdminLoginCard({ onLoggedIn }: { onLoggedIn: (token: string) => void }) {
  const go = useAppStore((s) => s.go)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!email || !password) {
      setError("Email and password are required.")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success)
        throw new Error(data?.message || "Login failed.")
      // v54: patients never receive a token here — their password sign-in
      // continues with an emailed code on the main login page.
      if (data.requiresOtp)
        throw new Error("Patient accounts sign in from the main login page.")
      if (data.user?.role !== "admin")
        throw new Error("This account is a patient, not an admin.")
      onLoggedIn(data.token)
      toast.success("Admin authenticated.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto my-10 w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm"
    >
      <div className="flex flex-col items-center text-center">
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-primary/10 text-primary">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">Admin Panel</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with an admin account to manage doctors, appointments and users.
        </p>
      </div>

      <form onSubmit={submit} noValidate className="mt-6 grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="admin-email">Email</Label>
          <Input
            id="admin-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Admin email"
            autoComplete="email"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="admin-password">Password</Label>
          <Input
            id="admin-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoComplete="current-password"
          />
        </div>

        {error && (
          <p className="rounded-md bg-rose-500/10 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <Button type="submit" disabled={loading} className="mt-2 w-full gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Enter admin panel
        </Button>
      </form>

      <div className="mt-6 flex justify-center">
        <Button
          type="button"
          variant="ghost"
          onClick={() => go("home")}
          className="gap-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Button>
      </div>
    </motion.div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Overview tab
// ───────────────────────────────────────────────────────────────────────
function StatTile({
  label,
  value,
  icon,
  tone,
}: {
  label: string
  value: string | number
  icon: React.ReactNode
  tone: string
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className={cn("grid h-8 w-8 place-items-center rounded-lg", tone)}>
          {icon}
        </span>
      </div>
      <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
    </div>
  )
}

function OverviewTab({ stats }: { stats: Stats | null }) {
  if (!stats)
    return <p className="text-sm text-muted-foreground">Loading stats…</p>

  const { totals, specialities, recent } = stats

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Doctors" value={totals.doctors} tone="bg-primary/10 text-primary" icon={<Stethoscope className="h-4 w-4" />} />
        <StatTile label="Patients" value={totals.patients} tone="bg-violet-500/10 text-violet-600 dark:text-violet-400" icon={<Users className="h-4 w-4" />} />
        <StatTile label="Appointments" value={totals.appointments} tone="bg-amber-500/10 text-amber-600 dark:text-amber-400" icon={<CalendarDays className="h-4 w-4" />} />
        <StatTile label="Today" value={totals.today} tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" icon={<Activity className="h-4 w-4" />} />
        <StatTile label="Active now" value={totals.active} tone="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" icon={<Activity className="h-4 w-4" />} />
        <StatTile label="Revenue" value={`₹${totals.revenue}`} tone="bg-rose-500/10 text-rose-600 dark:text-rose-400" icon={<CircleDollarSign className="h-4 w-4" />} />
      </div>

      {/* Speciality distribution */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <h3 className="text-sm font-semibold text-foreground">Doctors per speciality</h3>
        <div className="mt-4 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={specialities} margin={{ top: 8, right: 8, left: -16, bottom: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border) / 0.5)" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 10, fill: "currentColor" }}
                interval={0}
                angle={-35}
                textAnchor="end"
                height={60}
              />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "currentColor" }} />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted) / 0.5)" }}
                contentStyle={{
                  borderRadius: 8,
                  border: "1px solid hsl(var(--border))",
                  background: "hsl(var(--popover))",
                  color: "hsl(var(--popover-foreground))",
                  fontSize: 12,
                }}
              />
              <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent bookings */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <h3 className="text-sm font-semibold text-foreground">Recent bookings</h3>
        <div className="prescripto-scroll mt-3 max-h-72 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Doctor</TableHead>
                <TableHead>Slot</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">
                    No appointments yet.
                  </TableCell>
                </TableRow>
              ) : (
                recent.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium text-foreground">{a.userName}</TableCell>
                    <TableCell>{a.doctorName}</TableCell>
                    <TableCell>{a.slotDate} · {a.slotTime}</TableCell>
                    <TableCell>₹{a.amount}</TableCell>
                    <TableCell>
                      {a.cancelled ? (
                        <Badge variant="outline" className="text-rose-600 dark:text-rose-400">Cancelled</Badge>
                      ) : a.isCompleted ? (
                        <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400">Completed</Badge>
                      ) : (
                        <Badge variant="outline" className="text-primary">Active</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Doctors tab
// ───────────────────────────────────────────────────────────────────────
type EditState = {
  id: string | null // null = "Add new"
  name: string
  email: string
  speciality: string
  degree: string
  experience: string
  fees: string
  about: string
  address1: string
  address2: string
  workingHours: string
  image: string
  password: string
}

const EMPTY_EDIT: EditState = {
  id: null,
  name: "",
  email: "",
  speciality: "General physician",
  degree: "",
  experience: "0",
  fees: "0",
  about: "",
  address1: "",
  address2: "",
  workingHours: "10:00-19:00;1,2,3,4,5,6",
  image: "/doctors/doc1.png",
  password: "",
}

function DoctorsTab({
  doctors,
  specialities,
  onChanged,
}: {
  doctors: AdminDoctor[]
  specialities: string[]
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  function openAdd() {
    setEdit(EMPTY_EDIT)
    setOpen(true)
  }
  function openEdit(d: AdminDoctor) {
    setEdit({
      id: d.id,
      name: d.name,
      email: d.email,
      speciality: d.speciality,
      degree: d.degree,
      experience: String(d.experience),
      fees: String(d.fees),
      about: d.about,
      address1: d.address1,
      address2: d.address2,
      workingHours: d.workingHours,
      image: d.image,
      password: "",
    })
    setOpen(true)
  }

  async function save() {
    if (!edit.name.trim() || !edit.email.trim() || !edit.speciality.trim()) {
      toast.error("Name, email and speciality are required.")
      return
    }
    setSaving(true)
    try {
      if (edit.id) {
        // PATCH existing
        await adminFetch(`/api/admin/doctors/${edit.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: edit.name,
            speciality: edit.speciality,
            degree: edit.degree,
            experience: Number(edit.experience) || 0,
            fees: Number(edit.fees) || 0,
            about: edit.about,
            address1: edit.address1,
            address2: edit.address2,
            workingHours: edit.workingHours,
            image: edit.image,
            password: edit.password,
          }),
        })
        toast.success("Doctor updated.")
      } else {
        // POST new
        await adminFetch("/api/admin/doctors", {
          method: "POST",
          body: JSON.stringify({
            name: edit.name,
            email: edit.email,
            speciality: edit.speciality,
            degree: edit.degree,
            experience: Number(edit.experience) || 0,
            fees: Number(edit.fees) || 0,
            about: edit.about,
            address1: edit.address1,
            address2: edit.address2,
            workingHours: edit.workingHours,
            image: edit.image,
            password: edit.password,
          }),
        })
        toast.success("Doctor added — pending approval.")
      }
      setOpen(false)
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setSaving(false)
    }
  }

  async function toggleFlag(
    id: string,
    flag: "approved" | "available" | "paused",
    value: boolean
  ) {
    setBusyId(id)
    try {
      await adminFetch(`/api/admin/doctors/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ [flag]: value }),
      })
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed.")
    } finally {
      setBusyId(null)
    }
  }

  async function remove(d: AdminDoctor) {
    if (!confirm(`Delete ${d.name}? This also removes their appointments.`)) return
    setBusyId(d.id)
    try {
      await adminFetch(`/api/admin/doctors/${d.id}`, { method: "DELETE" })
      toast.success("Doctor removed.")
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {doctors.length} doctor{doctors.length === 1 ? "" : "s"} on file.
        </p>
        <Button onClick={openAdd} className="gap-2">
          <Stethoscope className="h-4 w-4" /> Add doctor
        </Button>
      </div>

      <div className="prescripto-scroll max-h-[28rem] overflow-y-auto rounded-xl border border-border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Doctor</TableHead>
              <TableHead>Speciality</TableHead>
              <TableHead>Fees</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Approved</TableHead>
              <TableHead>Listed</TableHead>
              <TableHead>Paused</TableHead>
              <TableHead>Password</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {doctors.map((d) => (
              <TableRow key={d.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <img src={d.image} alt="" className="h-8 w-8 rounded-full object-cover" />
                    <div>
                      <p className="font-medium text-foreground">{d.name}</p>
                      <p className="text-xs text-muted-foreground">{d.email}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>{d.speciality}</TableCell>
                <TableCell>₹{d.fees}</TableCell>
                <TableCell>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_TONE_CLASS[d.statusTone] || "bg-muted text-muted-foreground")}>
                    {d.statusLabel}
                  </span>
                </TableCell>
                <TableCell>
                  <Switch
                    checked={d.approved}
                    disabled={busyId === d.id}
                    onCheckedChange={(v) => toggleFlag(d.id, "approved", v)}
                    aria-label="Toggle approved"
                  />
                </TableCell>
                <TableCell>
                  <Switch
                    checked={d.available}
                    disabled={busyId === d.id}
                    onCheckedChange={(v) => toggleFlag(d.id, "available", v)}
                    aria-label="Toggle listed"
                  />
                </TableCell>
                <TableCell>
                  <Switch
                    checked={d.paused}
                    disabled={busyId === d.id}
                    onCheckedChange={(v) => toggleFlag(d.id, "paused", v)}
                    aria-label="Toggle paused"
                  />
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-xs">{d.passwordKind}</Badge>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(d)}>Edit</Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => remove(d)}
                      disabled={busyId === d.id}
                      aria-label="Delete doctor"
                      className="text-rose-600 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Add/Edit dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{edit.id ? "Edit doctor" : "Add new doctor"}</DialogTitle>
            <DialogDescription>
              {edit.id
                ? "Update any field. Leave password blank to keep the current one."
                : "New doctors start un-approved. Approve them from the table to list publicly."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label>Name</Label>
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} disabled={!!edit.id} />
            </div>
            <div className="grid gap-2">
              <Label>Email</Label>
              <Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} disabled={!!edit.id} />
            </div>
            <div className="grid gap-2">
              <Label>Speciality</Label>
              <Select value={edit.speciality} onValueChange={(v) => setEdit({ ...edit, speciality: v })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {specialities.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label>Degree</Label>
                <Input value={edit.degree} onChange={(e) => setEdit({ ...edit, degree: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label>Experience (yrs)</Label>
                <Input type="number" min={0} value={edit.experience} onChange={(e) => setEdit({ ...edit, experience: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label>Fees (₹)</Label>
                <Input type="number" min={0} value={edit.fees} onChange={(e) => setEdit({ ...edit, fees: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label>Portrait URL</Label>
                <Input value={edit.image} onChange={(e) => setEdit({ ...edit, image: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>Working hours</Label>
              <Input
                value={edit.workingHours}
                onChange={(e) => setEdit({ ...edit, workingHours: e.target.value })}
                placeholder="10:00-19:00;1,2,3,4,5,6"
              />
              <p className="text-xs text-muted-foreground">Format: <code>HH:MM-HH:MM;daynums</code> (0=Sun..6=Sat)</p>
            </div>
            <div className="grid gap-2">
              <Label>Address line 1</Label>
              <Input value={edit.address1} onChange={(e) => setEdit({ ...edit, address1: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>Address line 2</Label>
              <Input value={edit.address2} onChange={(e) => setEdit({ ...edit, address2: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>About</Label>
              <Textarea rows={3} value={edit.about} onChange={(e) => setEdit({ ...edit, about: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>{edit.id ? "Reset password (optional)" : "Password (optional)"}</Label>
              <Input type="password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} placeholder="Leave blank to use default" />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {edit.id ? "Save changes" : "Add doctor"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Appointments tab
// ───────────────────────────────────────────────────────────────────────
function AppointmentsTab({
  appointments,
  onChanged,
}: {
  appointments: AdminAppointment[]
  onChanged: () => void
}) {
  const [busyId, setBusyId] = useState<string | null>(null)

  async function act(id: string, action: "complete" | "cancel") {
    setBusyId(id)
    try {
      await adminFetch(`/api/admin/appointments/${id}`, {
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

  return (
    <div className="prescripto-scroll max-h-[32rem] overflow-y-auto rounded-xl border border-border bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Patient</TableHead>
            <TableHead>Doctor</TableHead>
            <TableHead>Slot</TableHead>
            <TableHead>Amount</TableHead>
            <TableHead>Status</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {appointments.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-sm text-muted-foreground">
                No appointments yet.
              </TableCell>
            </TableRow>
          ) : (
            appointments.map((a) => (
              <TableRow key={a.id}>
                <TableCell>
                  <p className="font-medium text-foreground">{a.userName}</p>
                  <p className="text-xs text-muted-foreground">{a.userEmail}</p>
                </TableCell>
                <TableCell>
                  <p className="font-medium text-foreground">{a.doctorName}</p>
                  <p className="text-xs text-muted-foreground">{a.doctorSpeciality}</p>
                </TableCell>
                <TableCell>{a.slotDate} · {a.slotTime}</TableCell>
                <TableCell>₹{a.amount}</TableCell>
                <TableCell>
                  {a.cancelled ? (
                    <Badge variant="outline" className="text-rose-600 dark:text-rose-400">Cancelled</Badge>
                  ) : a.isCompleted ? (
                    <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400">Completed</Badge>
                  ) : (
                    <Badge variant="outline" className="text-primary">Active</Badge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === a.id || a.isCompleted || a.cancelled}
                      onClick={() => act(a.id, "complete")}
                    >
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
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Users tab
// ───────────────────────────────────────────────────────────────────────
function UsersTab({ users }: { users: AdminUser[] }) {
  return (
    <div className="prescripto-scroll max-h-[32rem] overflow-y-auto rounded-xl border border-border bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Phone</TableHead>
            <TableHead>Gender</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Joined</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-sm text-muted-foreground">
                No users yet.
              </TableCell>
            </TableRow>
          ) : (
            users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium text-foreground">{u.name}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>{u.phone}</TableCell>
                <TableCell>{u.gender}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={u.role === "admin" ? "text-primary" : ""}>
                    {u.role}
                  </Badge>
                </TableCell>
                <TableCell>{new Date(u.createdAt).toLocaleDateString()}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Settings tab — OTP email delivery (SMTP)
// ───────────────────────────────────────────────────────────────────────
type MailStatus = {
  adminSmtp: { host: string; port: number; user: string; from: string } | null
  mode: "admin-smtp" | "env-smtp" | "resend" | "direct-mx" | "none"
  from: string | null
  googleClientId: string | null
  googleSource: "admin" | "env" | null
}

function SettingsTab() {
  const [status, setStatus] = useState<MailStatus | null>(null)
  const [host, setHost] = useState("")
  const [port, setPort] = useState("587")
  const [user, setUser] = useState("")
  const [pass, setPass] = useState("")
  const [from, setFrom] = useState("")
  const [saving, setSaving] = useState(false)
  const [testTo, setTestTo] = useState("")
  const [testing, setTesting] = useState(false)
  const [googleId, setGoogleId] = useState("")
  const [googleSaving, setGoogleSaving] = useState(false)
  const [curPw, setCurPw] = useState("")
  const [newPw, setNewPw] = useState("")
  const [pwSaving, setPwSaving] = useState(false)

  const loadStatus = useCallback(async () => {
    try {
      const s = await adminFetch<MailStatus>("/api/admin/settings")
      setStatus(s)
      if (s.adminSmtp) {
        setHost(s.adminSmtp.host)
        setPort(String(s.adminSmtp.port))
        setUser(s.adminSmtp.user)
        setFrom(s.adminSmtp.from)
      }
      setGoogleId(s.googleClientId ?? "")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load settings.")
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ host: host.trim(), port: Number(port) || 587, user: user.trim(), pass, from: from.trim() }),
      })
      toast.success(r.message)
      setPass("") // never keep the secret in the form
      await loadStatus()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.")
    } finally {
      setSaving(false)
    }
  }

  async function clearSettings() {
    setSaving(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ clear: true }),
      })
      toast.success(r.message)
      setHost(""); setPort("587"); setUser(""); setPass(""); setFrom("")
      await loadStatus()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear settings.")
    } finally {
      setSaving(false)
    }
  }

  async function sendTest(e: React.FormEvent) {
    e.preventDefault()
    if (!testTo.trim()) {
      toast.error("Enter an email address to send the test to.")
      return
    }
    setTesting(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings/test", {
        method: "POST",
        body: JSON.stringify({ to: testTo.trim() }),
      })
      toast.success(r.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test send failed.")
    } finally {
      setTesting(false)
    }
  }

  async function saveGoogle(e: React.FormEvent) {
    e.preventDefault()
    const v = googleId.trim()
    if (!v) {
      toast.error("Paste a Google OAuth client ID first (it ends with .apps.googleusercontent.com).")
      return
    }
    setGoogleSaving(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ googleClientId: v }),
      })
      toast.success(r.message)
      await loadStatus()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the Google client ID.")
    } finally {
      setGoogleSaving(false)
    }
  }

  async function clearGoogle() {
    setGoogleSaving(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ clearGoogle: true }),
      })
      toast.success(r.message)
      setGoogleId("")
      await loadStatus()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the Google client ID.")
    } finally {
      setGoogleSaving(false)
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (!curPw || !newPw) {
      toast.error("Enter your current and the new password.")
      return
    }
    setPwSaving(true)
    try {
      const r = await adminFetch<{ message: string }>("/api/admin/settings/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      })
      toast.success(r.message)
      setCurPw("")
      setNewPw("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change the password.")
    } finally {
      setPwSaving(false)
    }
  }

  const modeLabel: Record<MailStatus["mode"], string> = {
    "admin-smtp": "SMTP account saved here (recommended)",
    "env-smtp": "SMTP from environment variables",
    resend: "Resend API (environment)",
    "direct-mx": "Direct-to-MX last resort (unreliable)",
    none: "No email delivery — OTP login unavailable",
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="text-base font-semibold text-foreground">Email delivery for login codes</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Patients receive their one-time login codes by email. Attach a mail
          account here and it applies immediately — no redeploy needed.
        </p>
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="font-medium">Active:</span> {status ? modeLabel[status.mode] : "Loading…"}
          {status?.from ? <span className="block text-xs text-muted-foreground">From: {status.from}</span> : null}
        </p>

        <form onSubmit={save} className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="smtp-host">SMTP host</Label>
            <Input id="smtp-host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp-relay.brevo.com" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="smtp-port">Port</Label>
              <Input id="smtp-port" value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" placeholder="587" />
            </div>
            <div className="col-span-2 grid gap-2">
              <Label htmlFor="smtp-user">Username</Label>
              <Input id="smtp-user" value={user} onChange={(e) => setUser(e.target.value)} placeholder="your-alias@duck.com" />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="smtp-pass">Password / app password</Label>
            <Input id="smtp-pass" type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={status?.adminSmtp ? "(saved — leave blank to keep)" : "App password"} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="smtp-from">From (shown to recipients)</Label>
            <Input id="smtp-from" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="SymptoRoute <your-alias@duck.com>" />
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button type="submit" disabled={saving} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save settings
            </Button>
            {status?.adminSmtp && (
              <Button type="button" variant="outline" onClick={() => void clearSettings()} disabled={saving}>
                Remove
              </Button>
            )}
          </div>
        </form>

        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium">Recommended — keeps your personal
          mailbox out of the app:</span> a free sending relay delivers the
          codes through its own authenticated servers. With{" "}
          <span className="font-medium">Brevo</span> (300 emails/day free):
          sign up at brevo.com using a forwarding alias (e.g. your @duck.com
          address — it already receives SymptoRoute mail), click the
          sender-verification link that arrives through it, then create an SMTP
          key under SMTP &amp; API. Fill in host{" "}
          <span className="font-mono">smtp-relay.brevo.com</span>, port{" "}
          <span className="font-mono">587</span>, username = your Brevo login
          email, password = the SMTP key, From = the verified alias. Codes then
          land in Gmail inboxes reliably.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Your own Gmail also works (host <span className="font-mono">smtp.gmail.com</span>,
          port <span className="font-mono">587</span>, password = an{" "}
          <span className="font-medium">app password</span> from Google
          Account → Security → 2-Step Verification → App passwords). SendGrid,
          Outlook or any SMTP provider works the same way.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="text-base font-semibold text-foreground">Send a test email</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Verify the settings above by sending a real email — this is exactly
          the path login codes take.
        </p>
        <form onSubmit={sendTest} className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="test-to">Send test to</Label>
            <Input id="test-to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="any address you can check" />
          </div>
          <Button type="submit" disabled={testing} className="gap-2">
            {testing && <Loader2 className="h-4 w-4 animate-spin" />}
            Send test email
          </Button>
        </form>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Until a mail account is attached, the email-code login politely tells
          patients that codes can&apos;t be sent right now — the password login
          keeps working either way.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="text-base font-semibold text-foreground">Google sign-in (account picker)</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          With a Google OAuth client ID saved, the login page&apos;s
          &quot;Continue with Google&quot; button becomes Google&apos;s own
          button — one click opens the account picker with every Google
          account signed into the browser. Picking an account sends the usual
          emailed code; the ID token itself is verified server-side.
        </p>
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="font-medium">Status:</span>{" "}
          {status
            ? status.googleClientId
              ? status.googleSource === "admin"
                ? "Active — client ID saved here"
                : "Active — client ID from environment"
              : "Not configured — the Google button asks for the email"
            : "Loading…"}
        </p>

        <form onSubmit={saveGoogle} className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="google-client-id">Google OAuth client ID</Label>
            <Input
              id="google-client-id"
              value={googleId}
              onChange={(e) => setGoogleId(e.target.value)}
              placeholder="1234567890-abcdefg.apps.googleusercontent.com"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={googleSaving} className="gap-2">
              {googleSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save client ID
            </Button>
            {status?.googleSource === "admin" && (
              <Button type="button" variant="outline" onClick={() => void clearGoogle()} disabled={googleSaving}>
                Remove
              </Button>
            )}
          </div>
        </form>

        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Get one in 2 minutes:{" "}
          <span className="font-medium">Google Cloud Console</span> → APIs &amp;
          Services → Credentials → Create credentials → OAuth client ID → type{" "}
          <span className="font-medium">Web application</span>. Under
          &quot;Authorized JavaScript origins&quot; add this site&apos;s exact
          origin (e.g.{" "}
          <span className="font-mono">https://symptoroute.embarko.app</span>{" "}
          on the live deployment), then copy the client ID here. No client
          secret is needed — the sign-in uses Google&apos;s ID-token flow, and
          signatures are verified server-side.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="text-base font-semibold text-foreground">Admin account</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Change the password you use for this admin panel. A password set here
          is never reset by reboots or redeploys.
        </p>
        <form onSubmit={changePassword} className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="admin-cur-pw">Current password</Label>
            <Input
              id="admin-cur-pw"
              type="password"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="admin-new-pw">New password (min 10 characters)</Label>
            <Input
              id="admin-new-pw"
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <Button type="submit" disabled={pwSaving} className="gap-2">
            {pwSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Update password
          </Button>
        </form>
      </section>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────────────
// Main admin panel view
// ───────────────────────────────────────────────────────────────────────
export function AdminPanelView() {
  const go = useAppStore((s) => s.go)
  const [token, setToken] = useState<string | null>(null)
  const [tab, setTab] = useState<"overview" | "doctors" | "appointments" | "users" | "corrections" | "settings">("overview")
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState<Stats | null>(null)
  const [doctors, setDoctors] = useState<AdminDoctor[]>([])
  const [specialities, setSpecialities] = useState<string[]>([])
  const [appointments, setAppointments] = useState<AdminAppointment[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])

  // Restore token on mount (so a refresh keeps the admin session).
  useEffect(() => {
    const t = localStorage.getItem("adminToken")
    if (t) setToken(t)
  }, [])

  const refresh = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const [s, d, a, u] = await Promise.all([
        adminFetch<{ stats: Stats }>("/api/admin/stats"),
        adminFetch<{ doctors: AdminDoctor[]; specialities: string[] }>("/api/admin/doctors"),
        adminFetch<{ appointments: AdminAppointment[] }>("/api/admin/appointments"),
        adminFetch<{ users: AdminUser[] }>("/api/admin/users"),
      ])
      setStats(s.stats)
      setDoctors(d.doctors)
      setSpecialities(d.specialities)
      setAppointments(a.appointments)
      setUsers(u.users)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load admin data.")
      // 401/403 → token expired or not admin; log out.
      setToken(null)
      localStorage.removeItem("adminToken")
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (token) void refresh()
  }, [token, refresh])

  function logout() {
    localStorage.removeItem("adminToken")
    setToken(null)
    go("home")
  }

  if (!token) {
    return (
      <div className="min-h-screen bg-background">
        <AdminLoginCard
          onLoggedIn={(t) => {
            localStorage.setItem("adminToken", t)
            setToken(t)
          }}
        />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-base font-bold tracking-tight text-foreground sm:text-lg">Admin Panel</h1>
              <p className="text-xs text-muted-foreground">SymptoRoute control centre</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading} className="gap-2">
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

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="doctors">Doctors</TabsTrigger>
            <TabsTrigger value="appointments">Appointments</TabsTrigger>
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="corrections" className="gap-1.5">
              <NotebookPen className="h-4 w-4" />
              Corrections
            </TabsTrigger>
            <TabsTrigger value="settings" className="gap-1.5">
              <Settings className="h-4 w-4" />
              Settings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-6">
            <OverviewTab stats={stats} />
          </TabsContent>
          <TabsContent value="doctors" className="mt-6">
            <DoctorsTab doctors={doctors} specialities={specialities} onChanged={() => void refresh()} />
          </TabsContent>
          <TabsContent value="appointments" className="mt-6">
            <AppointmentsTab appointments={appointments} onChanged={() => void refresh()} />
          </TabsContent>
          <TabsContent value="users" className="mt-6">
            <UsersTab users={users} />
          </TabsContent>
          <TabsContent value="corrections" className="mt-6">
            <CorrectionsReviewTab role="admin" />
          </TabsContent>
          <TabsContent value="settings" className="mt-6">
            <SettingsTab />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
