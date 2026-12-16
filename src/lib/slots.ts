/**
 * Tiny slot-JSON helpers shared between appointment routes.
 *
 * `slotsBooked` on the Doctor row is stored as a JSON-encoded object of
 * { "d_m_yyyy": ["10:00", "16:00"] } — these helpers read it safely and
 * write it back as a compact string.
 */
export function readSlots(stored: string): Record<string, string[]> {
  try {
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

export function writeSlots(map: Record<string, string[]>): string {
  return JSON.stringify(map)
}
