"use client"

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { motion } from "framer-motion"
import {
  Loader2, LogIn, Save, Camera, Trash2, Lock, CheckCircle2, Sparkles, UserRound,
  MapPin, Phone, CalendarDays, Cake, ImagePlus,
} from "lucide-react"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import type { UserProfile } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const GENDERS = ["Not Selected", "Male", "Female", "Other"] as const

// ── helpers ──────────────────────────────────────────────────────────────────

function normaliseDob(value: string | null | undefined): string {
  if (!value || value === "Not Selected") return ""
  return value
}

function normaliseAge(value: string | null | undefined): string {
  if (!value || value === "Not Selected") return ""
  return value
}

function firstLetter(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim()
  if (!trimmed) return "U"
  return trimmed.charAt(0).toUpperCase()
}

type Snapshot = {
  name: string
  phone: string
  dob: string
  gender: string
  age: string
  address1: string
  address2: string
  image: string
}

function snapshotFromUser(u: UserProfile): Snapshot {
  return {
    name: u.name ?? "",
    phone: u.phone ?? "",
    dob: normaliseDob(u.dob),
    gender: u.gender ?? "Not Selected",
    age: normaliseAge(u.age),
    address1: u.address1 ?? "",
    address2: u.address2 ?? "",
    image: u.image ?? "",
  }
}

/**
 * Client-side photo pipeline: read the picked file, square center-crop it,
 * downscale to at most 512×512 and re-encode as JPEG (~0.85 quality). This
 * keeps even a 8 MB phone photo comfortably under the server's data-URL cap,
 * so profile photos never bloat the payload or the database row.
 */
async function processImageFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif|bmp)$/i.test(file.type))
    throw new Error("Please choose a PNG, JPG, WEBP or GIF image.")
  if (file.size > 8 * 1024 * 1024)
    throw new Error("That image is larger than 8 MB — please pick a smaller one.")

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error("Could not read that image."))
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error("Could not decode that image — it may be corrupted."))
    el.src = dataUrl
  })

  // Square center-crop
  const size = Math.min(img.naturalWidth, img.naturalHeight)
  if (size <= 0) throw new Error("That image has no visible pixels.")
  const sx = (img.naturalWidth - size) / 2
  const sy = (img.naturalHeight - size) / 2
  const out = Math.min(size, 512)

  const canvas = document.createElement("canvas")
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Your browser could not process that image.")
  // White backing so transparent PNGs don't turn black in JPEG
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, out, out)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(img, sx, sy, size, size, 0, 0, out, out)

  const encoded = canvas.toDataURL("image/jpeg", 0.85)
  if (!encoded.startsWith("data:image/jpeg;base64,"))
    throw new Error("Could not compress that image. Please try another one.")
  return encoded
}

// ── component ────────────────────────────────────────────────────────────────

const sectionVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0 },
}

export function MyProfileView() {
  const token = useAppStore((s) => s.token)
  const storeUser = useAppStore((s) => s.user)
  const setUser = useAppStore((s) => s.setUser)
  const go = useAppStore((s) => s.go)

  // Lazy initialisers pull from the cached store user so the form renders
  // instantly; the effect below hydrates with a fresh server profile.
  const [loading, setLoading] = useState<boolean>(() => Boolean(token))
  const [saving, setSaving] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [name, setName] = useState<string>(() => storeUser?.name ?? "")
  const [phone, setPhone] = useState<string>(() => storeUser?.phone ?? "")
  const [dob, setDob] = useState<string>(() => normaliseDob(storeUser?.dob))
  const [gender, setGender] = useState<string>(() => storeUser?.gender ?? "Not Selected")
  const [age, setAge] = useState<string>(() => normaliseAge(storeUser?.age))
  const [address1, setAddress1] = useState<string>(() => storeUser?.address1 ?? "")
  const [address2, setAddress2] = useState<string>(() => storeUser?.address2 ?? "")
  const [photo, setPhoto] = useState<string>(() => storeUser?.image ?? "")
  const [original, setOriginal] = useState<Snapshot | null>(
    () => (storeUser ? snapshotFromUser(storeUser) : null)
  )
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    api
      .getProfile()
      .then((data) => {
        if (!active) return
        const u = data.user
        setUser(u)
        setName(u.name ?? "")
        setPhone(u.phone ?? "")
        setDob(normaliseDob(u.dob))
        setGender(u.gender ?? "Not Selected")
        setAge(normaliseAge(u.age))
        setAddress1(u.address1 ?? "")
        setAddress2(u.address2 ?? "")
        setPhoto(u.image ?? "")
        setOriginal(snapshotFromUser(u))
      })
      .catch((err: unknown) => {
        if (!active) return
        toast.error(
          err instanceof Error ? err.message : "Could not load your profile."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token, setUser])

  const current: Snapshot = useMemo(
    () => ({ name, phone, dob, gender, age, address1, address2, image: photo }),
    [name, phone, dob, gender, age, address1, address2, photo]
  )
  const dirty = original !== null && current !== original &&
    (current.name !== original.name ||
      current.phone !== original.phone ||
      current.dob !== original.dob ||
      current.gender !== original.gender ||
      current.age !== original.age ||
      current.address1 !== original.address1 ||
      current.address2 !== original.address2 ||
      current.image !== original.image)

  // Live completion meter — updates as the user fills fields
  const completion = useMemo(() => {
    const checks = [
      Boolean(name.trim()),
      Boolean(phone.trim()) && phone !== "Not Selected",
      Boolean(dob),
      gender !== "Not Selected",
      Boolean(age.trim()) && age !== "Not Selected",
      Boolean(address1.trim()),
      Boolean(photo),
    ]
    return Math.round((checks.filter(Boolean).length / checks.length) * 100)
  }, [name, phone, dob, gender, age, address1, photo])

  // Auth gate — if not logged in (and not loading), prompt to log in.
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
          Please log in to view your profile
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage your photo, personal details, contact info and address once
          you&apos;re signed in.
        </p>
        <Button onClick={() => go("login")} className="mt-2 gap-2">
          <LogIn className="h-4 w-4" /> Log in
        </Button>
      </motion.div>
    )
  }

  function openPicker() {
    fileInputRef.current?.click()
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = "" // allow re-picking the same file
    if (!file) return
    setProcessing(true)
    try {
      const dataUrl = await processImageFile(file)
      setPhoto(dataUrl)
      toast.success("Photo ready — hit “Save information” to apply it.")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not use that image.")
    } finally {
      setProcessing(false)
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      toast.error("Please enter your full name.")
      return
    }
    setSaving(true)
    try {
      const data = await api.updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        dob: dob || "Not Selected",
        gender: gender || "Not Selected",
        age: age.trim(),
        address1: address1.trim(),
        address2: address2.trim(),
        image: photo,
      })
      setUser(data.user)
      setOriginal(snapshotFromUser(data.user))
      setJustSaved(true)
      window.setTimeout(() => setJustSaved(false), 2500)
      toast.success(data.message ?? "Profile updated successfully.")
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Could not update your profile."
      )
    } finally {
      setSaving(false)
    }
  }

  const displayName = name || storeUser?.name || "Your profile"
  const displayEmail = storeUser?.email ?? ""

  if (loading) {
    return (
      <div className="mx-auto my-6 w-full max-w-3xl animate-pulse rounded-3xl border border-border bg-card p-8 shadow-sm">
        <div className="flex flex-col items-center gap-5 sm:flex-row">
          <div className="h-28 w-28 rounded-full bg-muted" />
          <div className="flex-1 space-y-3 text-center sm:text-left">
            <div className="mx-auto h-7 w-48 rounded-lg bg-muted sm:mx-0" />
            <div className="mx-auto h-4 w-64 rounded-lg bg-muted sm:mx-0" />
          </div>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="h-4 w-24 rounded bg-muted" />
              <div className="h-10 w-full rounded-lg bg-muted" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto my-6 w-full max-w-3xl"
    >
      {/* Page header */}
      <div className="mb-5 flex items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            My <span className="text-wave">Profile</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep your details current so booking and reminders work smoothly.
          </p>
        </div>
        {dirty && (
          <Badge variant="outline" className="hidden shrink-0 gap-1.5 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 sm:inline-flex">
            <Sparkles className="h-3.5 w-3.5" /> Unsaved changes
          </Badge>
        )}
      </div>

      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
        {/* ── Banner: photo + identity + completion ── */}
        <div className="relative overflow-hidden border-b border-border bg-gradient-to-br from-primary/10 via-transparent to-violet-500/10 p-6 sm:p-8">
          {/* ambient aurora */}
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <span className="aurora-blob aurora-blob-1 -left-16 -top-20 h-48 w-48" />
            <span className="aurora-blob aurora-blob-2 -right-10 top-6 h-36 w-36" />
            <span className="aurora-blob aurora-blob-3 bottom-[-60px] left-1/3 h-40 w-40" />
          </div>

          <div className="relative flex flex-col items-center gap-6 sm:flex-row sm:items-center">
            {/* Avatar with photo controls */}
            <div className="group relative shrink-0">
              <button
                type="button"
                onClick={openPicker}
                disabled={processing}
                aria-label="Change profile photo"
                className="relative block cursor-pointer rounded-full outline-none ring-offset-2 ring-offset-card transition-transform duration-200 hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-80"
              >
                <span
                  aria-hidden
                  className="absolute -inset-1.5 rounded-full bg-gradient-to-tr from-cyan-400 via-sky-500 to-violet-500 opacity-80 transition-opacity group-hover:opacity-100"
                />
                <Avatar className="relative h-28 w-28 border-4 border-card">
                  {photo ? (
                    <AvatarImage src={photo} alt={`${displayName}'s profile photo`} />
                  ) : null}
                  <AvatarFallback className="bg-primary text-3xl font-bold text-primary-foreground">
                    {firstLetter(name || storeUser?.name)}
                  </AvatarFallback>
                </Avatar>
                {/* hover / focus overlay */}
                <span className="absolute inset-0 grid place-items-center rounded-full bg-foreground/45 text-foreground opacity-0 backdrop-blur-[2px] transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                  {processing ? (
                    <Loader2 className="h-7 w-7 animate-spin text-white" />
                  ) : (
                    <Camera className="h-7 w-7 text-white" />
                  )}
                </span>
              </button>
              {/* quick-action camera chip */}
              <Button
                type="button"
                size="icon"
                onClick={openPicker}
                disabled={processing}
                aria-label="Upload a new photo"
                className="absolute -bottom-0.5 -right-0.5 h-9 w-9 rounded-full shadow-md transition-transform hover:scale-110"
              >
                {processing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ImagePlus className="h-4 w-4" />
                )}
              </Button>
            </div>

            {/* Identity */}
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <h2 className="truncate text-2xl font-bold tracking-tight text-foreground">
                {displayName}
              </h2>
              {displayEmail && (
                <p className="mt-0.5 truncate text-sm text-muted-foreground">{displayEmail}</p>
              )}
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <Badge variant="secondary" className="gap-1.5 normal-case">
                  <UserRound className="h-3.5 w-3.5" />
                  {storeUser?.role === "admin" ? "Administrator" : "Patient"}
                </Badge>
                {photo ? (
                  <Badge variant="outline" className="gap-1.5 normal-case text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Photo added
                  </Badge>
                ) : (
                  <Badge variant="outline" className="gap-1.5 normal-case text-muted-foreground">
                    <Camera className="h-3.5 w-3.5" /> No photo yet
                  </Badge>
                )}
              </div>
            </div>

            {/* Completion meter */}
            <div className="w-full shrink-0 sm:w-44">
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>Profile strength</span>
                <span className="tabular-nums text-foreground">{completion}%</span>
              </div>
              <Progress value={completion} className="h-2" aria-label={`Profile ${completion}% complete`} />
              <p className="mt-1.5 hidden text-[11px] leading-snug text-muted-foreground sm:block">
                Add a photo and your details to reach 100%.
              </p>
            </div>
          </div>

          {/* Photo action row */}
          <div className="relative mt-5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
              className="sr-only"
              onChange={handleFileChange}
              aria-label="Choose a profile photo from your device"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openPicker}
              disabled={processing}
              className="gap-2 rounded-full"
            >
              {processing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              {photo ? "Change photo" : "Upload photo"}
            </Button>
            {photo && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPhoto("")}
                disabled={processing}
                className="gap-2 rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" /> Remove
              </Button>
            )}
            <span className="text-xs text-muted-foreground">
              PNG, JPG, WEBP or GIF — auto-cropped to a square.
            </span>
          </div>
        </div>

        {/* ── Form ── */}
        <form onSubmit={handleSubmit} noValidate className="p-6 sm:p-8">
          {/* Personal information */}
          <motion.section
            variants={sectionVariants}
            initial="hidden"
            animate="visible"
            transition={{ duration: 0.3, delay: 0.05 }}
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-foreground/70">
              <UserRound className="h-4 w-4 text-primary" /> Personal information
            </h3>
            <div className="mt-4 grid gap-5 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="profile-name">Full name</Label>
                <Input
                  id="profile-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="profile-phone">
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" /> Phone
                  </span>
                </Label>
                <Input
                  id="profile-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Not set"
                  inputMode="tel"
                  autoComplete="tel"
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="profile-dob">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" /> Date of birth
                  </span>
                </Label>
                <Input
                  id="profile-dob"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  max={new Date().toISOString().slice(0, 10)}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="profile-age">
                  <span className="inline-flex items-center gap-1.5">
                    <Cake className="h-3.5 w-3.5 text-muted-foreground" /> Age
                  </span>
                </Label>
                <Input
                  id="profile-age"
                  type="number"
                  min={1}
                  max={120}
                  inputMode="numeric"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="Not set"
                />
              </div>

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="profile-gender">Gender</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger id="profile-gender" className="w-full">
                    <SelectValue placeholder="Select gender" />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDERS.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </motion.section>

          <Separator className="my-7" />

          {/* Address */}
          <motion.section
            variants={sectionVariants}
            initial="hidden"
            animate="visible"
            transition={{ duration: 0.3, delay: 0.12 }}
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-foreground/70">
              <MapPin className="h-4 w-4 text-primary" /> Contact &amp; address
            </h3>
            <div className="mt-4 grid gap-5">
              <div className="grid gap-2">
                <Label htmlFor="profile-address1">Address line 1</Label>
                <Input
                  id="profile-address1"
                  value={address1}
                  onChange={(e) => setAddress1(e.target.value)}
                  placeholder="Street / locality"
                  autoComplete="address-line1"
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="profile-address2">Address line 2</Label>
                <Input
                  id="profile-address2"
                  value={address2}
                  onChange={(e) => setAddress2(e.target.value)}
                  placeholder="City, state, PIN"
                  autoComplete="address-line2"
                />
              </div>

              {/* Email is the verified identity anchor — read only */}
              <div className="grid gap-2">
                <Label htmlFor="profile-email">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-muted-foreground" /> Email (verified — can&apos;t be changed)
                  </span>
                </Label>
                <Input
                  id="profile-email"
                  value={displayEmail}
                  readOnly
                  disabled
                  className="cursor-not-allowed opacity-80"
                />
              </div>
            </div>
          </motion.section>

          {/* Footer: state + save */}
          <div className="mt-8 flex flex-col-reverse items-stretch justify-between gap-3 border-t border-border pt-6 sm:flex-row sm:items-center">
            <div className="flex min-h-5 items-center justify-center text-xs sm:justify-start" aria-live="polite">
              {justSaved ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" /> All changes saved
                </span>
              ) : dirty ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400">
                  <Sparkles className="h-4 w-4" /> You have unsaved changes
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Everything is up to date.
                </span>
              )}
            </div>
            <Button
              type="submit"
              disabled={saving || processing || !dirty}
              className="gap-2 rounded-full px-8 py-3 sm:min-w-44"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {saving ? "Saving…" : "Save information"}
            </Button>
          </div>
        </form>
      </div>
    </motion.div>
  )
}
