/**
 * Generic in-memory sliding-window rate limiter.
 *
 * Same pattern as the corrections lib's `patientFeedbackAllowed`, but
 * parameterised so any route can adopt it without duplicating the window
 * bookkeeping. Per-process (single-instance deployments — the same trade-off
 * the existing feedback limiter makes); keys are caller-scoped strings like
 * "analyze:1.2.3.4".
 */

const buckets = new Map<string, number[]>()

/** Records a hit and reports whether the key is still inside its budget. */
export function slidingWindowAllowed(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (hits.length >= max) {
    buckets.set(key, hits)
    return false
  }
  hits.push(now)
  buckets.set(key, hits)

  // Opportunistic pruning so a long-lived process never grows the map without
  // bound: once it gets large, drop expired buckets entirely.
  if (buckets.size > 4096) {
    for (const [k, v] of buckets) {
      if (v.every((t) => now - t >= windowMs)) buckets.delete(k)
    }
  }
  return true
}

/**
 * Client IP extraction shared by rate-limited routes (best effort).
 *
 * v80 security fix: use the RIGHTMOST `x-forwarded-for` entry. The first
 * (leftmost) entry is client-controlled — anyone can prepend a fake IP to
 * get a fresh rate-limit bucket (verified live against the Embarko edge,
 * 2026-12-11: 45 unique spoofed XFF values all passed a 40/min limit).
 * The rightmost entry is the one appended by the trusted proxy hop closest
 * to the app, so a spoofed header ("fake, realIP") resolves to the real
 * client IP. When no XFF is present the header was set (or replaced) by
 * the trusted gateway alone and is used as-is.
 */
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for")
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }
  return req.headers.get("x-real-ip")?.trim() || "anonymous"
}
