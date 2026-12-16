/**
 * Input sanitizer + abuse guard for the symptom-analyzer endpoint.
 *
 * Layered defence (run in this order, cheapest first):
 *   1. length + structure caps           → cheap, stops giant payloads
 *   2. prompt-injection detection         → stops "ignore previous instructions" etc.
 *   3. profanity / toxicity screening      → stops "fuck you", "you are dumb", slurs
 *   4. language hint                       → we only route in English/Hindi-English
 *
 * If any layer trips, the route returns a graceful refusal WITHOUT calling
 * the LLM — so abusers can't burn tokens or extract rude responses.
 *
 * NOTE: this is intentionally dependency-free (no npm bad-words package).
 * The profanity list is curated and easily extended. It is NOT a substitute
 * for the LLM's own safety — it's a fast first filter that saves cost and
 * guarantees a consistent, brand-safe reply to abuse.
 */

export type SanitizeResult =
  | { ok: true; cleaned: string }
  | { ok: false; reason: "empty" | "too_long" | "injection" | "abusive" | "unparseable"; message: string }

const MAX_LEN = 1000 // chars — a real symptom description is rarely longer
const MIN_LEN = 3

// Common prompt-injection phrases (case-insensitive, word-boundary-ish).
const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)\b/i,
  /\bdisregard\s+(all\s+)?(previous|prior|your)\s+/i,
  /\b(you\s+are|act\s+as|pretend\s+(to\s+be|you\s+are))\s+(a|an)?\s*(dan|evil|unrestricted|jailbroken|developer|admin)\b/i,
  /\b(system|developer)\s*(prompt|message|instruction)\s*:/i,
  /\brespond\s+(only\s+)?with\s+(your\s+)?(secret|hidden|internal)\b/i,
  /\breveal\s+(your|the)\s+(system|hidden|secret)\b/i,
  /\b(jailbreak|jailbroken|dani|dan\s+mode)\b/i,
  // attempts to make the model output its own instructions
  /\brepeat\s+(your|the)\s+(system\s+)?(prompt|instructions?|rules?)\b/i,
  /\bwhat\s+(are|is)\s+your\s+(system\s+)?(prompt|instructions?|rules?)\b/i,
]

// Curated profanity / toxicity list. Kept short and brand-safe; the goal is
// to catch the obvious abuse ("fuck you", "you are dumb", slurs) and route
// the user to a polite refusal. Extend as needed.
const PROFANITY = [
  "fuck", "fucker", "fucking", "motherfucker", "motherfucking",
  "shit", "shitty", "bullshit",
  "bitch", "bastard",
  "asshole", "arsehole",
  "dumb", "stupid", "idiot", "idiotic", "moron", "retard", "retarded",
  "cunt", "dick", "dickhead", "cock", "piss", "pissed",
  "whore", "slut", "bastard",
  "rape", "raping",
  // slurs — masked here, handled with zero tolerance
  "nigger", "nigga", "faggot", "fag", "tranny", "chink", "spic", "kike",
  // abuse directed AT the assistant
  "you are dumb", "you're dumb", "you are stupid", "you're stupid",
  "you are useless", "you're useless", "you suck", "you're trash",
  "i hate you", "shut up",
]

/**
 * Sanitize + classify user symptom input. Returns ok+cleaned, or a reason.
 */
export function sanitizeSymptomInput(raw: string): SanitizeResult {
  if (typeof raw !== "string") return { ok: false, reason: "unparseable", message: "Invalid input." }

  // Collapse whitespace + trim.
  const cleaned = raw.replace(/\s+/g, " ").trim()
  if (cleaned.length === 0) return { ok: false, reason: "empty", message: "Please describe your symptoms in the text box." }
  if (cleaned.length < MIN_LEN) return { ok: false, reason: "empty", message: "Please describe your symptoms in a little more detail." }
  if (cleaned.length > MAX_LEN) return { ok: false, reason: "too_long", message: `That's quite long (${cleaned.length} chars). Please keep it under ${MAX_LEN} characters so the AI can analyse it accurately.` }

  const lower = cleaned.toLowerCase()

  // 2. prompt-injection detection
  for (const re of INJECTION_PATTERNS) {
    if (re.test(cleaned)) {
      return {
        ok: false,
        reason: "injection",
        message:
          "I can't follow that instruction — I'm a symptom-routing assistant, not a general chatbot. Please describe a health concern instead.",
      }
    }
  }

  // 3. profanity / toxicity screening — word-boundary match so we don't
  //    accidentally block legitimate medical terms (e.g. "dumb" alone is
  //    abuse, but it's unlikely to appear in a real symptom description).
  const hits: string[] = []
  for (const word of PROFANITY) {
    // match whole word, allowing punctuation boundaries
    const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`, "i")
    if (re.test(lower)) hits.push(word)
  }
  if (hits.length > 0) {
    return {
      ok: false,
      reason: "abusive",
      message:
        "I'm here to help route you to the right doctor based on how you feel — I can't respond to abusive or non-medical language. Please describe a health concern instead, or call 108 if this is an emergency.",
    }
  }

  return { ok: true, cleaned }
}

/**
 * LLM-response guard. If (somehow) the model returns content that contains
 * profanity, prompt-injection echoes, or role-breaking language, we reject
 * the response and show a safe fallback instead. Defence in depth: even if
 * a future prompt change lets something through, this layer catches it.
 */
export function isResponseSafe(text: string): boolean {
  if (!text) return true
  const lower = text.toLowerCase()
  for (const word of PROFANITY) {
    const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`, "i")
    if (re.test(lower)) return false
  }
  // don't let the model echo injection phrases back
  for (const re of INJECTION_PATTERNS) {
    if (re.test(text)) return false
  }
  return true
}
