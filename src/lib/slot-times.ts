/**
 * Shared bookable-slot grid (v80 security fix).
 *
 * `POST /api/appointments` historically validated `slotTime` against this
 * hourly whitelist, but the payment routes only ran a loose `^\d{2}:\d{2}$`
 * regex — so alias strings ("9:00", "09:00") and off-grid half-hours
 * ("10:30") could double-book the same wall-clock hour. Every booking path
 * (free route, create-order, verify) now validates against this one grid.
 */
export const SLOT_TIMES: readonly string[] = Array.from(
  { length: 14 },
  (_, i) => `${8 + i}:00`
)

/** Server-side booking horizon: slotDate may be at most this many days out. */
export const MAX_BOOKING_AHEAD_DAYS = 14

/** Validate a "d_m_yyyy" slotDate and enforce the booking horizon. */
export function isValidSlotDate(slotDate: string): boolean {
  if (!/^\d+_\d+_\d{4}$/.test(slotDate)) return false
  const [d, m, y] = slotDate.split("_").map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const when = new Date(y, m - 1, d)
  if (isNaN(when.getTime())) return false
  const horizon = new Date()
  horizon.setDate(horizon.getDate() + MAX_BOOKING_AHEAD_DAYS)
  horizon.setHours(23, 59, 59, 999)
  return when.getTime() <= horizon.getTime()
}
