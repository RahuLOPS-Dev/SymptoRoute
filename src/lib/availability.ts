/**
 * availability.ts — time-aware doctor availability (IST).
 * workingHours format: "10:00-19:00;1,2,3,4,5,6" (start-end; comma wkday nums, 0=Sun..6=Sat)
 */
export type WorkingHours = { start: string; end: string; days: number[] }
export type DoctorStatus = { available: boolean; label: string; tone: "open"|"closed"|"off"|"paused"|"offline"|"unapproved" }

export function parseWorkingHours(raw?: string | null): WorkingHours {
  const fb: WorkingHours = { start: "10:00", end: "19:00", days: [1,2,3,4,5,6] }
  if (!raw) return fb
  const [hours, daysPart] = raw.split(";")
  if (!hours) return fb
  const [start, end] = hours.split("-").map(s => (s ?? "").trim())
  if (!start || !end) return fb
  let days: number[] = []
  if (daysPart) days = daysPart.split(",").map(s => parseInt(s.trim(), 10)).filter(n => n >= 0 && n <= 6)
  if (days.length === 0) days = [1,2,3,4,5,6]
  return { start, end, days }
}

export function nowIST(): Date {
  return new Date(Date.now() + (5 * 60 + 30) * 60 * 1000)
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(n => parseInt(n, 10))
  return (isNaN(h) || isNaN(m)) ? -1 : h * 60 + m
}

export function doctorStatus(wh: string|null|undefined, available: boolean, paused: boolean, approved: boolean): DoctorStatus {
  if (!approved) return { available: false, label: "Pending", tone: "unapproved" }
  if (paused) return { available: false, label: "Paused", tone: "paused" }
  if (!available) return { available: false, label: "Offline", tone: "offline" }
  const w = parseWorkingHours(wh)
  const now = nowIST()
  const dow = now.getUTCDay()
  if (!w.days.includes(dow)) return { available: false, label: "Closed", tone: "off" }
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes()
  const start = toMinutes(w.start), end = toMinutes(w.end)
  if (nowMin < start) return { available: false, label: `Opens ${w.start}`, tone: "closed" }
  if (nowMin >= end) return { available: false, label: "Closed", tone: "closed" }
  return { available: true, label: "Open now", tone: "open" }
}

export function slotAllowedForDoctor(wh: string|null|undefined, slotDate: string, slotTime: string): boolean {
  const w = parseWorkingHours(wh)
  const [d, m, y] = slotDate.split("_").map(Number)
  if (!d || !m || !y) return false
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (!w.days.includes(dow)) return false
  const t = toMinutes(slotTime), s = toMinutes(w.start), e = toMinutes(w.end)
  return t >= 0 && s >= 0 && e >= 0 && t >= s && t < e
}

export function isSlotStarted(slotDate: string, slotTime: string): boolean {
  const [d, m, y] = slotDate.split("_").map(Number)
  const h = parseInt(String(slotTime).split(":")[0], 10)
  if (!d || !m || !y || isNaN(h)) return false
  return Date.UTC(y, m - 1, d, h) - (5 * 60 + 30) * 60 * 1000 <= Date.now()
}

export function hoursLabel(wh: string|null|undefined): string {
  const w = parseWorkingHours(wh)
  const names = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]
  const sorted = [...w.days].sort((a, b) => a - b)
  const ranges: string[] = []
  let i = 0
  while (i < sorted.length) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    ranges.push(i === j ? names[sorted[i]] : `${names[sorted[i]]}–${names[sorted[j]]}`)
    i = j + 1
  }
  return `${w.start} – ${w.end} · ${ranges.join(", ")}`
}
